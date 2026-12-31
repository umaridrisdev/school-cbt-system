import { Router } from "express";
import {
  academicSessionSchema,
  classSchema,
  csvFileSchema,
  DEFAULT_GRADING_SCALE,
  normalizeGradingScale,
  schoolSettingsSchema,
  subjectSchema,
  teacherAssignmentSchema,
  termSchema,
} from "@cbt/shared";
import { prisma } from "../lib/db.js";
import { requireRole } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { parse, wrap } from "../lib/http.js";
import { parseImportCsv } from "../lib/csv-import.js";

export const schoolRouter = Router();
const admin = requireRole("ADMIN");
const staff = requireRole("ADMIN", "TEACHER");

// ---- School settings (singleton row id=1) ----
schoolRouter.get(
  "/settings",
  requireRole("ADMIN", "TEACHER", "STUDENT"),
  wrap(async (_req, res) => {
    const s = await prisma.schoolSettings.findUnique({ where: { id: 1 } });
    const loginRules = await prisma.$queryRaw<Array<{ studentsMustChoosePassword: boolean; teachersCanResetStudentPasswords: boolean }>>`SELECT "studentsMustChoosePassword", "teachersCanResetStudentPasswords" FROM "SchoolSettings" WHERE id = 1`;
    res.json(s
      ? { ...s, ...loginRules[0], gradingScale: normalizeGradingScale(s.gradingScale) }
      : { id: 1, name: "", passMark: 40, gradingScale: DEFAULT_GRADING_SCALE, studentsMustChoosePassword: false, teachersCanResetStudentPasswords: false });
  })
);

schoolRouter.put(
  "/settings",
  admin,
  wrap(async (req, res) => {
    const data = parse(schoolSettingsSchema, req.body);
    const { studentsMustChoosePassword, teachersCanResetStudentPasswords, ...profile } = data;
    const clean = { ...profile, email: data.email || null };
    const saved = await prisma.schoolSettings.upsert({
      where: { id: 1 },
      update: clean,
      create: { id: 1, ...clean },
    });
    await prisma.$executeRaw`UPDATE "SchoolSettings" SET "studentsMustChoosePassword" = ${studentsMustChoosePassword}, "teachersCanResetStudentPasswords" = ${teachersCanResetStudentPasswords} WHERE id = 1`;
    await audit(req, "SETTINGS_UPDATED", "SchoolSettings", "1");
    res.json({ ...saved, studentsMustChoosePassword, teachersCanResetStudentPasswords });
  })
);

// ---- Academic sessions & terms ----
schoolRouter.get(
  "/sessions",
  staff,
  wrap(async (_req, res) => {
    res.json(
      await prisma.academicSession.findMany({
        orderBy: { name: "desc" },
        include: { terms: { orderBy: { name: "asc" } } },
      })
    );
  })
);

schoolRouter.post(
  "/sessions",
  admin,
  wrap(async (req, res) => {
    const data = parse(academicSessionSchema, req.body);
    const created = await prisma.$transaction(async (tx) => {
      if (data.isCurrent) await tx.academicSession.updateMany({ data: { isCurrent: false } });
      return tx.academicSession.create({ data: { name: data.name, isCurrent: !!data.isCurrent } });
    });
    await audit(req, "SESSION_CREATED", "AcademicSession", created.id, { name: created.name });
    res.status(201).json(created);
  })
);

schoolRouter.post(
  "/sessions/:id/make-current",
  admin,
  wrap(async (req, res) => {
    await prisma.$transaction([
      prisma.academicSession.updateMany({ data: { isCurrent: false } }),
      prisma.academicSession.update({ where: { id: req.params.id }, data: { isCurrent: true } }),
    ]);
    await audit(req, "SESSION_SET_CURRENT", "AcademicSession", req.params.id);
    res.json({ ok: true });
  })
);

schoolRouter.post(
  "/terms",
  admin,
  wrap(async (req, res) => {
    const data = parse(termSchema, req.body);
    const created = await prisma.$transaction(async (tx) => {
      if (data.isCurrent) await tx.term.updateMany({ data: { isCurrent: false } });
      return tx.term.create({
        data: { name: data.name, academicSessionId: data.academicSessionId, isCurrent: !!data.isCurrent },
      });
    });
    await audit(req, "TERM_CREATED", "Term", created.id, { name: created.name });
    res.status(201).json(created);
  })
);

schoolRouter.post(
  "/terms/:id/make-current",
  admin,
  wrap(async (req, res) => {
    await prisma.$transaction([
      prisma.term.updateMany({ data: { isCurrent: false } }),
      prisma.term.update({ where: { id: req.params.id }, data: { isCurrent: true } }),
    ]);
    await audit(req, "TERM_SET_CURRENT", "Term", req.params.id);
    res.json({ ok: true });
  })
);

// ---- Classes ----
schoolRouter.get(
  "/classes",
  staff,
  wrap(async (_req, res) => {
    const classes = await prisma.class.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { enrollments: true } } },
    });
    res.json(classes);
  })
);

schoolRouter.post(
  "/classes",
  admin,
  wrap(async (req, res) => {
    const created = await prisma.class.create({ data: parse(classSchema, req.body) });
    await audit(req, "CLASS_CREATED", "Class", created.id, { name: created.name });
    res.status(201).json(created);
  })
);

schoolRouter.post(
  "/classes/import",
  admin,
  wrap(async (req, res) => {
    const { csv } = parse(csvFileSchema, req.body);
    let rows: Record<string, string>[];
    try {
      rows = parseImportCsv(csv, (header) => header.toLowerCase().replace(/[\s_-]+/g, ""));
    } catch {
      return res.status(400).json({ error: "Could not read the CSV file. Check the header row and commas." });
    }
    if (rows.length > 500) return res.status(400).json({ error: "Import at most 500 classes at a time" });

    const existing = await prisma.class.findMany({ select: { name: true } });
    const names = new Set(existing.map((klass) => klass.name.trim().toLowerCase()));
    const created: { name: string }[] = [];
    const skipped: { row: number; reason: string }[] = [];
    for (const [i, row] of rows.entries()) {
      const result = classSchema.safeParse({ name: row.class || row.name || row.classname || "" });
      if (!result.success) {
        skipped.push({ row: i + 2, reason: "Class name is invalid" });
        continue;
      }
      const nameKey = result.data.name.toLowerCase();
      if (names.has(nameKey)) {
        skipped.push({ row: i + 2, reason: "Class name already exists" });
        continue;
      }
      const klass = await prisma.class.create({ data: result.data });
      names.add(nameKey);
      created.push({ name: klass.name });
    }
    await audit(req, "CLASSES_IMPORTED", "Class", undefined, { created: created.length, skipped: skipped.length });
    res.status(201).json({ created, skipped });
  })
);
schoolRouter.patch(
  "/classes/:id",
  admin,
  wrap(async (req, res) => {
    const updated = await prisma.class.update({ where: { id: req.params.id }, data: parse(classSchema, req.body) });
    await audit(req, "CLASS_UPDATED", "Class", updated.id);
    res.json(updated);
  })
);

schoolRouter.delete(
  "/classes/:id",
  admin,
  wrap(async (req, res) => {
    await prisma.class.delete({ where: { id: req.params.id } });
    await audit(req, "CLASS_DELETED", "Class", req.params.id);
    res.json({ ok: true });
  })
);

// ---- Subjects ----
schoolRouter.get(
  "/subjects",
  staff,
  wrap(async (_req, res) => {
    res.json(await prisma.subject.findMany({ orderBy: { name: "asc" } }));
  })
);

schoolRouter.post(
  "/subjects",
  admin,
  wrap(async (req, res) => {
    const data = parse(subjectSchema, req.body);
    const created = await prisma.subject.create({ data: { ...data, code: data.code || null } });
    await audit(req, "SUBJECT_CREATED", "Subject", created.id, { name: created.name });
    res.status(201).json(created);
  })
);

schoolRouter.post(
  "/subjects/import",
  admin,
  wrap(async (req, res) => {
    const { csv } = parse(csvFileSchema, req.body);
    let rows: Record<string, string>[];
    try {
      rows = parseImportCsv(csv, (header) => header.toLowerCase().replace(/[\s_-]+/g, ""));
    } catch {
      return res.status(400).json({ error: "Could not read the CSV file. Check the header row and commas." });
    }
    if (rows.length > 500) return res.status(400).json({ error: "Import at most 500 subjects at a time" });

    const existing = await prisma.subject.findMany({ select: { name: true, code: true } });
    const names = new Set(existing.map((subject) => subject.name.trim().toLowerCase()));
    const codes = new Set(existing.map((subject) => subject.code?.trim().toLowerCase()).filter((code): code is string => Boolean(code)));
    const created: { name: string; code: string | null }[] = [];
    const skipped: { row: number; reason: string }[] = [];

    for (const [i, row] of rows.entries()) {
      const result = subjectSchema.safeParse({
        name: row.subject || row.name || row.subjectname || "",
        code: row.code || row.subjectcode || null,
      });
      if (!result.success) {
        skipped.push({ row: i + 2, reason: "Subject name or code is invalid" });
        continue;
      }
      const nameKey = result.data.name.toLowerCase();
      const codeKey = result.data.code?.toLowerCase();
      if (names.has(nameKey)) {
        skipped.push({ row: i + 2, reason: "Subject name already exists" });
        continue;
      }
      if (codeKey && codes.has(codeKey)) {
        skipped.push({ row: i + 2, reason: "Subject code already exists" });
        continue;
      }
      const subject = await prisma.subject.create({ data: { ...result.data, code: result.data.code || null } });
      names.add(nameKey);
      if (codeKey) codes.add(codeKey);
      created.push({ name: subject.name, code: subject.code });
    }

    await audit(req, "SUBJECTS_IMPORTED", "Subject", undefined, { created: created.length, skipped: skipped.length });
    res.status(201).json({ created, skipped });
  })
);

schoolRouter.delete(
  "/subjects/:id",
  admin,
  wrap(async (req, res) => {
    await prisma.subject.delete({ where: { id: req.params.id } });
    await audit(req, "SUBJECT_DELETED", "Subject", req.params.id);
    res.json({ ok: true });
  })
);

// ---- Teacher assignments ----
schoolRouter.get(
  "/teacher-assignments",
  admin,
  wrap(async (_req, res) => {
    res.json(
      await prisma.teacherAssignment.findMany({
        include: {
          teacher: { select: { id: true, fullName: true, username: true } },
          class: true,
          subject: true,
        },
      })
    );
  })
);

schoolRouter.post(
  "/teacher-assignments",
  admin,
  wrap(async (req, res) => {
    const data = parse(teacherAssignmentSchema, req.body);
    const teacher = await prisma.user.findUniqueOrThrow({ where: { id: data.teacherId } });
    if (teacher.role !== "TEACHER") return res.status(400).json({ error: "Selected user is not a teacher" });
    const created = await prisma.teacherAssignment.create({ data });
    await audit(req, "TEACHER_ASSIGNED", "TeacherAssignment", created.id, data);
    res.status(201).json(created);
  })
);

schoolRouter.delete(
  "/teacher-assignments/:id",
  admin,
  wrap(async (req, res) => {
    await prisma.teacherAssignment.delete({ where: { id: req.params.id } });
    await audit(req, "TEACHER_UNASSIGNED", "TeacherAssignment", req.params.id);
    res.json({ ok: true });
  })
);
