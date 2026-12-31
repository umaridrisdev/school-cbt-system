import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Router, type Request } from "express";
import { bankSchema, questionCsvSchema, questionSchema } from "@cbt/shared";
import { prisma } from "../lib/db.js";
import { requireRole } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { canUseSubject } from "../lib/access.js";
import { parse, wrap } from "../lib/http.js";
import { parseImportCsv } from "../lib/csv-import.js";

const uploadsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../uploads/questions");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

export const banksRouter = Router();
banksRouter.use(requireRole("ADMIN", "TEACHER"));

const questionInclude = { options: { orderBy: { position: "asc" as const } } };

async function loadBank(req: Request, id: string) {
  const bank = await prisma.questionBank.findUnique({ where: { id } });
  if (!bank || bank.archived) return null;
  if (req.user!.role !== "ADMIN" && bank.ownerId !== req.user!.id) return null;
  return bank;
}

async function loadQuestion(req: Request, id: string) {
  const q = await prisma.question.findUnique({ where: { id }, include: { bank: true, options: true } });
  if (!q) return null;
  if (req.user!.role !== "ADMIN" && q.bank.ownerId !== req.user!.id) return null;
  return q;
}

// ---- Banks ----
banksRouter.get(
  "/",
  wrap(async (req, res) => {
    const banks = await prisma.questionBank.findMany({
      where: { archived: false, ...(req.user!.role === "ADMIN" ? {} : { ownerId: req.user!.id }) },
      orderBy: [{ subject: { name: "asc" } }, { name: "asc" }],
      include: {
        subject: { select: { id: true, name: true } },
        owner: { select: { fullName: true } },
        _count: { select: { questions: { where: { archived: false } } } },
      },
    });
    res.json(banks);
  })
);

banksRouter.post(
  "/",
  wrap(async (req, res) => {
    const data = parse(bankSchema, req.body);
    if (!(await canUseSubject(req.user!, data.subjectId)))
      return res.status(403).json({ error: "You are not assigned to that subject" });
    const bank = await prisma.questionBank.create({ data: { ...data, ownerId: req.user!.id } });
    await audit(req, "BANK_CREATED", "QuestionBank", bank.id, { name: bank.name });
    res.status(201).json(bank);
  })
);

banksRouter.patch(
  "/:id",
  wrap(async (req, res) => {
    const bank = await loadBank(req, req.params.id);
    if (!bank) return res.status(404).json({ error: "Question bank not found" });
    const { name } = parse(bankSchema.pick({ name: true }), req.body);
    res.json(await prisma.questionBank.update({ where: { id: bank.id }, data: { name } }));
  })
);

banksRouter.delete(
  "/:id",
  wrap(async (req, res) => {
    const bank = await loadBank(req, req.params.id);
    if (!bank) return res.status(404).json({ error: "Question bank not found" });
    const usedQuestions = await prisma.examQuestion.count({ where: { question: { bankId: bank.id } } });
    if (usedQuestions > 0)
      return res.status(409).json({ error: "This bank has questions used in a test, so it cannot be deleted. You can hide it instead." });
    await prisma.questionBank.delete({ where: { id: bank.id } });
    await audit(req, "BANK_DELETED", "QuestionBank", bank.id, { name: bank.name });
    res.json({ ok: true });
  })
);

banksRouter.post(
  "/:id/archive",
  wrap(async (req, res) => {
    const bank = await loadBank(req, req.params.id);
    if (!bank) return res.status(404).json({ error: "Question bank not found" });
    const updated = await prisma.questionBank.update({ where: { id: bank.id }, data: { archived: true } });
    await audit(req, "BANK_ARCHIVED", "QuestionBank", bank.id, { name: bank.name });
    res.json(updated);
  })
);

// ---- Questions ----
banksRouter.get(
  "/:id/questions",
  wrap(async (req, res) => {
    const bank = await loadBank(req, req.params.id);
    if (!bank) return res.status(404).json({ error: "Question bank not found" });
    const questions = await prisma.question.findMany({
      where: { bankId: bank.id, archived: false },
      orderBy: { createdAt: "asc" },
      include: questionInclude,
    });
    res.json({ bank, questions });
  })
);

function toCreate(q: ReturnType<typeof questionSchema.parse>) {
  return {
    type: q.type,
    text: q.text,
    marks: q.marks,
    topic: q.topic || null,
    difficulty: q.difficulty,
    explanation: q.explanation || null,
    options:
      q.type === "ESSAY"
        ? undefined
        : { create: (q.options || []).map((o, i) => ({ text: o.text, isCorrect: o.isCorrect, position: i })) },
  };
}

banksRouter.post(
  "/:id/questions",
  wrap(async (req, res) => {
    const bank = await loadBank(req, req.params.id);
    if (!bank) return res.status(404).json({ error: "Question bank not found" });
    const q = parse(questionSchema, req.body);
    const created = await prisma.question.create({
      data: { bankId: bank.id, ...toCreate(q) },
      include: questionInclude,
    });
    res.status(201).json(created);
  })
);

/**
 * CSV import. Header row required. Columns:
 *   question, optionA … optionF (at least A and B), correct (A–F), marks, topic, difficulty
 */
banksRouter.post(
  "/:id/import",
  wrap(async (req, res) => {
    const bank = await loadBank(req, req.params.id);
    if (!bank) return res.status(404).json({ error: "Question bank not found" });
    const { csv } = parse(questionCsvSchema, req.body);

    let rows: Record<string, string>[];
    try {
      rows = parseImportCsv(csv, (header) => header.toLowerCase().replace(/[\s_]+/g, ""), true);
    } catch {
      return res.status(400).json({ error: "Could not read the CSV file. Check the header row and commas." });
    }
    if (rows.length > 500) return res.status(400).json({ error: "Import at most 500 questions at a time" });

    const letters = ["a", "b", "c", "d", "e", "f"];
    const valid: ReturnType<typeof questionSchema.parse>[] = [];
    const skipped: { row: number; reason: string }[] = [];

    rows.forEach((r, i) => {
      const correct = (r.correct || r.answer || "").trim().toLowerCase();
      const options = letters
        .map((l) => ({ l, text: (r[`option${l}`] || "").trim() }))
        .filter((o) => o.text)
        .map((o) => ({ text: o.text, isCorrect: o.l === correct }));
      const parsed = questionSchema.safeParse({
        text: r.question || r.text || "",
        marks: r.marks ? Number(r.marks) : 1,
        topic: r.topic || null,
        difficulty: (r.difficulty || "MEDIUM").toUpperCase(),
        options,
      });
      if (parsed.success) valid.push(parsed.data);
      else skipped.push({ row: i + 2, reason: parsed.error.issues[0]?.message ?? "Invalid row" });
    });

    await prisma.$transaction(valid.map((q) => prisma.question.create({ data: { bankId: bank.id, ...toCreate(q) } })));
    await audit(req, "QUESTIONS_IMPORTED", "QuestionBank", bank.id, { created: valid.length, skipped: skipped.length });
    res.json({ created: valid.length, skipped });
  })
);

export const questionsRouter = Router();

// Image serving: accessible to any authenticated user (student, teacher, admin)
questionsRouter.get(
  "/images/:filename",
  wrap(async (req, res) => {
    if (!req.user) return res.status(401).json({ error: "Authentication required" });
    const filename = path.basename(req.params.filename);
    const filePath = path.join(uploadsDir, filename);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: "Image not found" });

    const ext = path.extname(filename).toLowerCase();
    const mimeMap: Record<string, string> = {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".gif": "image/gif",
    };
    const mimeType = mimeMap[ext] || "application/octet-stream";
    res.setHeader("Content-Type", mimeType);
    res.setHeader("Cache-Control", "private, max-age=86400");
    fs.createReadStream(filePath).pipe(res);
  })
);

questionsRouter.use(requireRole("ADMIN", "TEACHER"));

questionsRouter.post(
  "/:id/image",
  wrap(async (req, res) => {
    const question = await loadQuestion(req, req.params.id);
    if (!question) return res.status(404).json({ error: "Question not found" });

    const { data } = req.body;
    if (!data || typeof data !== "string") {
      return res.status(400).json({ error: "Image data is required" });
    }

    const matches = data.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
    let ext = "png";
    let base64String = data;
    if (matches) {
      ext = matches[1].toLowerCase();
      if (ext === "jpeg") ext = "jpg";
      base64String = matches[2];
    }

    const allowedExts = ["png", "jpg", "jpeg", "webp", "gif"];
    if (!allowedExts.includes(ext)) {
      return res.status(400).json({ error: "Unsupported image format. Allowed: PNG, JPG, WebP, GIF." });
    }

    const buffer = Buffer.from(base64String, "base64");
    if (buffer.length > 2 * 1024 * 1024) {
      return res.status(400).json({ error: "Image size exceeds 2 MB limit" });
    }

    if (question.imagePath) {
      const oldPath = path.join(uploadsDir, path.basename(question.imagePath));
      if (fs.existsSync(oldPath)) {
        try { fs.unlinkSync(oldPath); } catch {}
      }
    }

    const filename = `${question.id}-${Date.now()}.${ext}`;
    const targetPath = path.join(uploadsDir, filename);
    fs.writeFileSync(targetPath, buffer);

    await prisma.question.update({
      where: { id: question.id },
      data: { imagePath: filename },
    });

    await audit(req, "QUESTION_IMAGE_UPLOADED", "Question", question.id, { filename, size: buffer.length });
    res.json({ ok: true, imagePath: filename });
  })
);

questionsRouter.delete(
  "/:id/image",
  wrap(async (req, res) => {
    const question = await loadQuestion(req, req.params.id);
    if (!question) return res.status(404).json({ error: "Question not found" });

    if (question.imagePath) {
      const filePath = path.join(uploadsDir, path.basename(question.imagePath));
      if (fs.existsSync(filePath)) {
        try { fs.unlinkSync(filePath); } catch {}
      }
      await prisma.question.update({
        where: { id: question.id },
        data: { imagePath: null },
      });
      await audit(req, "QUESTION_IMAGE_DELETED", "Question", question.id, { filename: question.imagePath });
    }

    res.json({ ok: true });
  })
);

questionsRouter.put(
  "/:id",
  wrap(async (req, res) => {
    const existing = await loadQuestion(req, req.params.id);
    if (!existing) return res.status(404).json({ error: "Question not found" });
    const q = parse(questionSchema, req.body);
    const updated = await prisma.$transaction(async (tx) => {
      await tx.questionOption.deleteMany({ where: { questionId: existing.id } });
      return tx.question.update({ where: { id: existing.id }, data: toCreate(q), include: questionInclude });
    });
    // Published exams keep their own frozen copy, so editing here never changes them.
    res.json(updated);
  })
);

questionsRouter.delete(
  "/:id",
  wrap(async (req, res) => {
    const existing = await loadQuestion(req, req.params.id);
    if (!existing) return res.status(404).json({ error: "Question not found" });
    const used = await prisma.examQuestion.count({ where: { questionId: existing.id } });
    if (used > 0) {
      // Keep it for exam history; just hide it from the bank.
      await prisma.question.update({ where: { id: existing.id }, data: { archived: true } });
    } else {
      await prisma.question.delete({ where: { id: existing.id } });
    }
    res.json({ ok: true, archived: used > 0 });
  })
);
