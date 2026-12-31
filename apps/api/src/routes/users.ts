import { Router } from "express";
import { createUserSchema, csvImportSchema, enrolSchema, updateUserSchema } from "@cbt/shared";
import { prisma } from "../lib/db.js";
import { generatePassword, hashPassword, requireRole } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { parse, wrap } from "../lib/http.js";
import { parseImportCsv } from "../lib/csv-import.js";
import { env } from "../lib/env.js";
import { generateStudentPassword, uniqueStudentUsername } from "../lib/student-credentials.js";

export const usersRouter = Router();
usersRouter.use(requireRole("ADMIN"));
export const peopleRouter = Router();
peopleRouter.use(requireRole("ADMIN", "TEACHER"));

async function studentLoginSettings() {
  const rows = await prisma.$queryRaw<Array<{ studentsMustChoosePassword: boolean; teachersCanResetStudentPasswords: boolean }>>`SELECT "studentsMustChoosePassword", "teachersCanResetStudentPasswords" FROM "SchoolSettings" WHERE id = 1`;
  return rows[0] ?? { studentsMustChoosePassword: false, teachersCanResetStudentPasswords: false };
}

async function canManageStudent(req: import("express").Request, studentId: string) {
  if (req.user?.role === "ADMIN") return true;
  const settings = await studentLoginSettings();
  if (!settings?.teachersCanResetStudentPasswords) return false;
  const assignments = await prisma.teacherAssignment.findMany({ where: { teacherId: req.user!.id }, select: { classId: true } });
  const allowed = new Set(assignments.map((a) => a.classId));
  const sessionId = await currentSessionId();
  if (!sessionId) return false;
  const activeClasses = await prisma.enrollment.findMany({ where: { studentId, academicSessionId: sessionId, classId: { in: [...allowed] } }, select: { classId: true } });
  return activeClasses.length > 0;
}

const publicUser = {
  id: true,
  username: true,
  fullName: true,
  role: true,
  active: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

async function currentSessionId() {
  const s = await prisma.academicSession.findFirst({ where: { isCurrent: true } });
  return s?.id ?? null;
}

usersRouter.get("/export-students", wrap(async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const classId = typeof req.query.classId === "string" ? req.query.classId : undefined;
  const session = await prisma.academicSession.findFirst({ where: { isCurrent: true } });
  const students = await prisma.user.findMany({
    where: {
      role: "STUDENT",
      ...(q ? { OR: [{ fullName: { contains: q, mode: "insensitive" as const } }, { username: { contains: q, mode: "insensitive" as const } }] } : {}),
      ...(session ? { enrollments: { some: { academicSessionId: session.id, ...(classId ? { classId } : {}) } } } : {}),
    },
    orderBy: { fullName: "asc" },
    select: { fullName: true, username: true, active: true, enrollments: { where: session ? { academicSessionId: session.id, ...(classId ? { classId } : {}) } : undefined, select: { class: { select: { name: true } } } } },
  });
  const cell = (value: string) => {
    const safe = /^[=+@\-\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const lines = ["fullName,admissionNumber,class,active", ...students.map((student) => [student.fullName, student.username, student.enrollments[0]?.class.name ?? "", student.active ? "true" : "false"].map(cell).join(","))];
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="student-records.csv"');
  res.send(`\uFEFF${lines.join("\r\n")}`);
}));

usersRouter.get(
  "/",
  wrap(async (req, res) => {
    const role = typeof req.query.role === "string" ? req.query.role : undefined;
    const classId = typeof req.query.classId === "string" ? req.query.classId : undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const sessionId = await currentSessionId();
    const users = await prisma.user.findMany({
      where: {
        ...(role === "ADMIN" || role === "TEACHER" || role === "STUDENT" ? { role } : {}),
        ...(q ? { OR: [{ fullName: { contains: q, mode: "insensitive" } }, { username: { contains: q, mode: "insensitive" } }] } : {}),
        ...(classId ? { enrollments: { some: { classId, academicSessionId: sessionId ?? undefined } } } : {}),
      },
      orderBy: [{ role: "asc" }, { fullName: "asc" }],
      take: 500,
      select: {
        ...publicUser,
        enrollments: {
          where: { academicSessionId: sessionId ?? "none" },
          select: { class: { select: { id: true, name: true } } },
        },
      },
    });
    res.json(users.map(({ enrollments, ...u }) => ({ ...u, class: enrollments[0]?.class ?? null })));
  })
);

usersRouter.post(
  "/",
  wrap(async (req, res) => {
    const data = parse(createUserSchema, req.body);
    const sessionId = await currentSessionId();
    if (data.role === "STUDENT" && data.classId && !sessionId)
      return res.status(400).json({ error: "Set a current academic session before enrolling students" });
    const taken = new Set((await prisma.user.findMany({ select: { username: true } })).map((u) => u.username.toLowerCase()));
    const username = data.role === "STUDENT"
      ? uniqueStudentUsername(data.fullName, taken, data.admissionNumber) ?? ""
      : data.username?.trim().toLowerCase() || "";
    if (!username || taken.has(username.toLowerCase())) return res.status(409).json({ error: "Username is invalid or already in use" });
    const password = data.role === "STUDENT" ? generateStudentPassword() : data.password ?? generatePassword();
    const schoolSettings = data.role === "STUDENT" ? await studentLoginSettings() : null;
    const user = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          username,
          fullName: data.fullName,
          role: data.role,
          passwordHash: await hashPassword(password),
          mustChangePassword: data.role === "STUDENT" ? !!schoolSettings?.studentsMustChoosePassword : true,
        },
        select: publicUser,
      });
      if (data.role === "STUDENT" && data.classId && sessionId)
        await tx.enrollment.create({ data: { studentId: u.id, classId: data.classId, academicSessionId: sessionId } });
      return u;
    });
    await audit(req, "USER_CREATED", "User", user.id, { username: user.username, role: user.role });
    // The generated password is shown once so staff can hand it to the user.
    res.status(201).json({ user, temporaryPassword: password });
  })
);

usersRouter.patch(
  "/:id",
  wrap(async (req, res) => {
    const data = parse(updateUserSchema, req.body);
    if (req.params.id === req.user!.id && (data.active === false || (data.role && data.role !== "ADMIN")))
      return res.status(400).json({ error: "You cannot disable or demote your own account" });
    const user = await prisma.user.update({ where: { id: req.params.id }, data, select: publicUser });
    if (data.active === false) await prisma.session.deleteMany({ where: { userId: user.id } });
    await audit(req, "USER_UPDATED", "User", user.id, data);
    res.json(user);
  })
);

usersRouter.post(
  "/:id/reset-password",
  wrap(async (req, res) => {
    const target = await prisma.user.findUniqueOrThrow({ where: { id: req.params.id }, select: { role: true } });
    const password = target.role === "STUDENT" ? generateStudentPassword() : generatePassword();
    const settings = target.role === "STUDENT" ? await studentLoginSettings() : null;
    await prisma.user.update({
      where: { id: req.params.id },
      data: { passwordHash: await hashPassword(password), mustChangePassword: target.role === "STUDENT" ? !!settings?.studentsMustChoosePassword : true, failedLogins: 0, lockedUntil: null },
    });
    await prisma.session.deleteMany({ where: { userId: req.params.id } });
    await audit(req, "PASSWORD_RESET", "User", req.params.id);
    res.json({ temporaryPassword: password });
  })
);

usersRouter.post(
  "/enrol",
  wrap(async (req, res) => {
    const { studentId, classId } = parse(enrolSchema, req.body);
    const sessionId = await currentSessionId();
    if (!sessionId) return res.status(400).json({ error: "Set a current academic session first" });
    const student = await prisma.user.findUniqueOrThrow({ where: { id: studentId } });
    if (student.role !== "STUDENT") return res.status(400).json({ error: "Only students can be enrolled" });
    const e = await prisma.enrollment.upsert({
      where: { studentId_academicSessionId: { studentId, academicSessionId: sessionId } },
      update: { classId },
      create: { studentId, classId, academicSessionId: sessionId },
    });
    await audit(req, "STUDENT_ENROLLED", "Enrollment", e.id, { studentId, classId });
    res.json(e);
  })
);

/**
 * CSV import for students. Columns (header row required):
 *   fullName (or name)  — required
 *   admissionNumber     — optional; used as username when supplied
 * Each created student gets a generated one-time password, returned once.
 */
usersRouter.post(
  "/import-students",
  wrap(async (req, res) => {
    const { csv, classId } = parse(csvImportSchema, req.body);
    const sessionId = await currentSessionId();
    if (!sessionId) return res.status(400).json({ error: "Set a current academic session first" });
    await prisma.class.findUniqueOrThrow({ where: { id: classId } });

    let rows: Record<string, string>[];
    try {
      rows = parseImportCsv(csv, (header) => header.toLowerCase().replace(/\s+/g, ""));
    } catch {
      return res.status(400).json({ error: "Could not read the CSV file. Check the header row and commas." });
    }
    if (rows.length > 500) return res.status(400).json({ error: "Import at most 500 students at a time" });

    const taken = new Set((await prisma.user.findMany({ select: { username: true } })).map((u) => u.username.toLowerCase()));
    const schoolSettings = await studentLoginSettings();
    const created: { fullName: string; username: string; temporaryPassword: string }[] = [];
    const skipped: { row: number; reason: string }[] = [];

    for (const [i, row] of rows.entries()) {
      const fullName = (row.fullname || row.name || "").trim();
      if (fullName.length < 2) {
        skipped.push({ row: i + 2, reason: "Missing name" });
        continue;
      }
      const admissionNumber = (row.admissionnumber || row.admissionno || row.admission || "").trim();
      let username = "";
      if (admissionNumber) {
        const normalized = uniqueStudentUsername(fullName, taken, admissionNumber);
        if (!normalized) { skipped.push({ row: i + 2, reason: "Admission number is invalid or already in use" }); continue; }
        username = normalized;
      } else {
        const generated = uniqueStudentUsername(fullName, taken);
        if (!generated) { skipped.push({ row: i + 2, reason: "Could not generate a unique username" }); continue; }
        username = generated;
      }
      const password = generateStudentPassword();
      const u = await prisma.user.create({
        data: { username, fullName, role: "STUDENT", passwordHash: await hashPassword(password), mustChangePassword: !!schoolSettings?.studentsMustChoosePassword },
      });
      await prisma.enrollment.create({ data: { studentId: u.id, classId, academicSessionId: sessionId } });
      taken.add(username.toLowerCase());
      created.push({ fullName, username, temporaryPassword: password });
    }
    await audit(req, "STUDENTS_IMPORTED", "Class", classId, { created: created.length, skipped: skipped.length });
    res.json({ created, skipped });
  })
);

export const auditRouter = Router();

peopleRouter.get("/students", wrap(async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const classId = typeof req.query.classId === "string" ? req.query.classId : undefined;
  const session = await currentSessionId();
  const ownClasses = req.user!.role === "TEACHER"
    ? (await prisma.teacherAssignment.findMany({ where: { teacherId: req.user!.id }, select: { classId: true } })).map((x) => x.classId)
    : undefined;
  const settings = await studentLoginSettings();
  if (req.user!.role === "TEACHER" && !settings?.teachersCanResetStudentPasswords) return res.status(403).json({ error: "Student login management is disabled for teachers" });
  const allowedClasses = ownClasses ? (classId ? ownClasses.filter((id) => id === classId) : ownClasses) : undefined;
  const enrollments = { some: { ...(session ? { academicSessionId: session } : {}), ...(classId ? { classId } : {}), ...(allowedClasses ? { classId: { in: allowedClasses } } : {}) } };
  const students = await prisma.user.findMany({
    where: { role: "STUDENT", ...(q ? { OR: [{ fullName: { contains: q, mode: "insensitive" } }, { username: { contains: q, mode: "insensitive" } }] } : {}), enrollments },
    orderBy: { fullName: "asc" }, take: req.user!.role === "ADMIN" && req.query.all === "1" ? 5000 : 100,
    select: { id: true, fullName: true, username: true, active: true, lastLoginAt: true, enrollments: { where: session ? { academicSessionId: session } : undefined, select: { class: { select: { id: true, name: true } } } } },
  });
  res.json(students.map(({ enrollments: e, ...s }) => ({ ...s, class: e[0]?.class ?? null })));
}));

peopleRouter.post("/students/:id/give-login", wrap(async (req, res) => {
  const student = await prisma.user.findUniqueOrThrow({ where: { id: req.params.id }, select: { id: true, role: true, fullName: true, username: true, enrollments: { select: { classId: true, class: { select: { name: true } } } } } });
  if (student.role !== "STUDENT") return res.status(404).json({ error: "Student not found" });
  const cls = student.enrollments[0];
  if (!(await canManageStudent(req, student.id))) return res.status(403).json({ error: "You do not have permission to manage this student" });
  const password = generateStudentPassword();
  const settings = await studentLoginSettings();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: student.id }, data: { passwordHash: await hashPassword(password), mustChangePassword: !!settings?.studentsMustChoosePassword, failedLogins: 0, lockedUntil: null } });
    await tx.session.deleteMany({ where: { userId: student.id } });
  });
  await audit(req, "STUDENT_LOGIN_ISSUED", "User", student.id, { username: student.username });
  res.json({ fullName: student.fullName, username: student.username, className: cls?.class.name ?? "Unassigned", temporaryPassword: password });
}));

peopleRouter.post("/students/:id/disable", wrap(async (req, res) => {
  const student = await prisma.user.findUniqueOrThrow({ where: { id: req.params.id }, select: { id: true, role: true, username: true, enrollments: { select: { classId: true } } } });
  if (student.role !== "STUDENT") return res.status(404).json({ error: "Student not found" });
  if (!(await canManageStudent(req, student.id))) return res.status(403).json({ error: "You do not have permission to manage this student" });
  await prisma.$transaction([prisma.user.update({ where: { id: student.id }, data: { active: false } }), prisma.session.deleteMany({ where: { userId: student.id } })]);
  await audit(req, "STUDENT_DISABLED", "User", student.id, { username: student.username });
  res.json({ ok: true });
}));

peopleRouter.post("/classes/:id/reset-logins", requireRole("ADMIN"), wrap(async (req, res) => {
  const classId = req.params.id;
  const current = await prisma.academicSession.findFirst({ where: { isCurrent: true } });
  const students = await prisma.user.findMany({ where: { role: "STUDENT", enrollments: { some: { classId, ...(current ? { academicSessionId: current.id } : {}) } } }, select: { id: true, fullName: true, username: true } });
  const active = await prisma.attempt.count({ where: { status: "IN_PROGRESS", student: { enrollments: { some: { classId, ...(current ? { academicSessionId: current.id } : {}) } } } } });
  if (active) return res.status(409).json({ error: "Cannot reset logins while an assessment is in progress for this class" });
  const settings = await studentLoginSettings();
  // Generate each displayed password and hash the same value without persisting plaintext.
  const credentials = await Promise.all(students.map(async (student) => { const password = generateStudentPassword(); return { ...student, password, hash: await hashPassword(password) }; }));
  await prisma.$transaction(async (tx) => {
    for (const row of credentials) await tx.user.update({ where: { id: row.id }, data: { passwordHash: row.hash, mustChangePassword: !!settings?.studentsMustChoosePassword, failedLogins: 0, lockedUntil: null } });
    await tx.session.deleteMany({ where: { userId: { in: students.map((s) => s.id) } } });
  });
  const cls = await prisma.class.findUniqueOrThrow({ where: { id: classId }, select: { name: true } });
  await audit(req, "CLASS_STUDENT_LOGINS_RESET", "Class", classId, { studentCount: students.length });
  res.json({ className: cls.name, created: credentials.map(({ fullName, username, password }) => ({ fullName, username, temporaryPassword: password, className: cls.name })) });
}));
usersRouter.get(
  "/staff-login-failures",
  wrap(async (_req, res) => {
    const since = new Date(Date.now() - 24 * 60 * 60_000);
    const count = await prisma.auditLog.count({
      where: { action: { in: ["STAFF_LOGIN_FAILED", "STAFF_LOGIN_BLOCKED_IP"] }, createdAt: { gte: since } },
    });
    res.json({ count, since: since.toISOString() });
  })
);

usersRouter.get(
  "/staff-access-status",
  wrap(async (_req, res) => {
    const since = new Date(Date.now() - 24 * 60 * 60_000);
    const blocked = await prisma.auditLog.findMany({
      where: { action: "STAFF_LOGIN_BLOCKED_IP", createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { ipAddress: true, createdAt: true },
    });
    res.json({
      allowedCidrs: env.staffAllowedCidrs?.trim() || "127.0.0.1/32, ::1/128 (default)",
      since: since.toISOString(),
      blockedSignIns: blocked,
    });
  })
);

auditRouter.get(
  "/",
  requireRole("ADMIN"),
  wrap(async (req, res) => {
    const { action, actorId, startDate, endDate, page = "1", limit = "50" } = req.query;
    const where: any = {};
    if (action && typeof action === "string") {
      where.action = action;
    }
    if (actorId && typeof actorId === "string") {
      where.actorId = actorId;
    }
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate && typeof startDate === "string") {
        where.createdAt.gte = new Date(startDate);
      }
      if (endDate && typeof endDate === "string") {
        const end = new Date(endDate);
        if (!endDate.includes("T")) {
          end.setHours(23, 59, 59, 999);
        }
        where.createdAt.lte = end;
      }
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(200, Math.max(10, Number(limit) || 50));
    const skip = (pageNum - 1) * limitNum;

    const [logs, total, actions, actors] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limitNum,
        include: { actor: { select: { id: true, username: true, fullName: true } } },
      }),
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({ select: { action: true }, distinct: ["action"] }),
      prisma.user.findMany({
        where: { auditLogs: { some: {} } },
        select: { id: true, username: true, fullName: true },
        orderBy: { fullName: "asc" },
      }),
    ]);

    res.json({
      logs,
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
      availableActions: actions.map((a) => a.action).sort(),
      availableActors: actors,
    });
  })
);
