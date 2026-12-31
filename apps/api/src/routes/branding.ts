import { Router } from "express";
import { prisma } from "../lib/db.js";
import { requireRole } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { wrap } from "../lib/http.js";
import { DEFAULT_GRADING_SCALE } from "@cbt/shared";

export const brandingRouter = Router();

function detectImageMime(buffer: Buffer): "image/png" | "image/jpeg" | "image/webp" | null {
  if (buffer.length < 12) return null;

  // PNG magic: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG magic: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // WebP: RIFF ... WEBP
  const riff = buffer.toString("ascii", 0, 4);
  const webp = buffer.toString("ascii", 8, 12);
  if (riff === "RIFF" && webp === "WEBP") {
    return "image/webp";
  }

  return null;
}

// Public metadata
brandingRouter.get(
  "/",
  wrap(async (_req, res) => {
    const s = await prisma.schoolSettings.findUnique({ where: { id: 1 } });
    res.json({
      name: s?.name || "Your School",
      motto: s?.motto || null,
      address: s?.address || null,
      hasLogo: Boolean(s?.logoData),
      version: s?.logoVersion || 0,
      defaultCaWeight: s?.defaultCaWeight || 20,
      defaultExamWeight: s?.defaultExamWeight || 60,
    });
  })
);

// Public logo with ETag caching
brandingRouter.get(
  "/logo",
  wrap(async (req, res) => {
    const s = await prisma.schoolSettings.findUnique({
      where: { id: 1 },
      select: { logoData: true, logoMime: true, logoVersion: true },
    });
    if (!s || !s.logoData || !s.logoMime) {
      return res.status(404).json({ error: "No logo uploaded" });
    }

    const etag = `"logo-v${s.logoVersion}"`;
    if (req.headers["if-none-match"] === etag) {
      return res.status(304).end();
    }

    // Use res.type() (not res.setHeader) so Express does NOT append "; charset=utf-8"
    // to binary image types. Then res.end() to skip any further body processing.
    res.type(s.logoMime);
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.end(s.logoData);
  })
);

// Admin-only upload
brandingRouter.post(
  "/logo",
  requireRole("ADMIN"),
  wrap(async (req, res) => {
    const { data } = req.body;
    if (!data || typeof data !== "string") {
      return res.status(400).json({ error: "Image data is required (base64 string)" });
    }

    // Strip data URL prefix if provided: e.g. data:image/png;base64,...
    const base64Data = data.replace(/^data:[a-zA-Z0-9/+-]+;base64,/, "");
    const buffer = Buffer.from(base64Data, "base64");

    if (buffer.length > 512 * 1024) {
      return res.status(400).json({ error: "Logo file size exceeds the 512 KB limit" });
    }

    const mime = detectImageMime(buffer);
    if (!mime) {
      return res.status(400).json({
        error: "Invalid image format. Only PNG, JPEG, or WebP files are accepted (SVG is not allowed).",
      });
    }

    const updated = await prisma.schoolSettings.upsert({
      where: { id: 1 },
      update: {
        logoData: buffer,
        logoMime: mime,
        logoVersion: { increment: 1 },
      },
      create: {
        id: 1,
        name: "Your School",
        passMark: 40,
        gradingScale: DEFAULT_GRADING_SCALE,
        logoData: buffer,
        logoMime: mime,
        logoVersion: 1,
      },
      select: { logoVersion: true, name: true },
    });

    await audit(req, "SCHOOL_LOGO_UPLOADED", "SchoolSettings", "1", { mime, size: buffer.length });
    res.json({ ok: true, version: updated.logoVersion });
  })
);

brandingRouter.delete(
  "/logo",
  requireRole("ADMIN"),
  wrap(async (req, res) => {
    await prisma.schoolSettings.update({
      where: { id: 1 },
      data: {
        logoData: null,
        logoMime: null,
        logoVersion: { increment: 1 },
      },
    });

    await audit(req, "SCHOOL_LOGO_DELETED", "SchoolSettings", "1");
    res.json({ ok: true });
  })
);
