import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { authenticate } from "./lib/auth.js";
import { prisma } from "./lib/db.js";
import { env } from "./lib/env.js";
import { errorHandler } from "./lib/http.js";
import { authRouter } from "./routes/auth.js";
import { schoolRouter } from "./routes/school.js";
import { auditRouter, peopleRouter, usersRouter } from "./routes/users.js";
import { banksRouter, questionsRouter } from "./routes/banks.js";
import { examsRouter, teachingRouter } from "./routes/exams.js";
import { studentRouter } from "./routes/student.js";
import { brandingRouter } from "./routes/branding.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  // CSP/HSTS are left to defaults except those that break plain-HTTP LAN use.
  app.use(
    helmet({
      hsts: env.httpsEnabled ? { maxAge: 31536000, includeSubDomains: true } : false,
      contentSecurityPolicy: {
        useDefaults: true,
        directives: { "upgrade-insecure-requests": env.httpsEnabled ? [] : null },
      },
    })
  );
  app.use(express.json({ limit: "3mb" }));
  app.use(cookieParser());

  // CSRF defence in depth: reject cross-origin state-changing requests.
  app.use("/api", (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const origin = req.get("origin");
    if (origin && new URL(origin).host !== req.get("host"))
      return res.status(403).json({ error: "Cross-origin request blocked" });
    next();
  });

  app.use("/api", authenticate);
  // Liveness + database check; also used by the pilot monitoring script. Contains no student data.
  app.get("/api/health", async (_req, res) => {
    const t0 = Date.now();
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({
        ok: true,
        db: true,
        dbMs: Date.now() - t0,
        uptimeSec: Math.round(process.uptime()),
        rssMb: Math.round(process.memoryUsage().rss / 1048576),
        time: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ ok: false, db: false });
    }
  });
  app.use("/api/auth", authRouter);
  app.use("/api/school", schoolRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/people", peopleRouter);
  app.use("/api/audit", auditRouter);
  app.use("/api/teaching", teachingRouter);
  app.use("/api/banks", banksRouter);
  app.use("/api/questions", questionsRouter);
  app.use("/api/exams", examsRouter);
  app.use("/api/student", studentRouter);
  app.use("/api/branding", brandingRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

  // Serve the built frontend from the same origin.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const webDist = path.resolve(here, "../../web/dist");
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get("*", (_req, res) => res.sendFile(path.join(webDist, "index.html")));
  }

  app.use(errorHandler);
  return app;
}
