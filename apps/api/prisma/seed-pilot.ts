/**
 * Creates (or removes) disposable data for the LAN pilot and load tests.
 *
 *   npm run pilot:seed -- --students 60 --questions 40 --minutes 30
 *   npm run pilot:seed -- --cleanup
 *
 * Every run creates a NEW published exam ("PILOT run ...") so the same pilot students can sit it again.
 * Pilot accounts are named pilot001, pilot002, ... and pilot.teacher. Remove them with --cleanup
 * when the pilot is over: they share a password kept in PILOT_PASSWORD or generated internally.
 * Password values are never printed; set PILOT_PASSWORD in the shell before seeding if load-test
 * clients need to reuse it.
 */
import crypto from "node:crypto";
import { hashPassword } from "../src/lib/password.js";
import { PrismaClient } from "@prisma/client";
import { assertTestDatabase, loadTestDatabaseConfig } from "../src/lib/test-database.js";

loadTestDatabaseConfig();
assertTestDatabase();

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const PILOT_USER = /^pilot(\d{3,}|\.teacher)$/;

function randomPassword(len = 12) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return Array.from({ length: len }, () => chars[crypto.randomInt(chars.length)]).join("");
}

async function cleanup() {
  const exams = await prisma.exam.findMany({ where: { title: { startsWith: "PILOT" } }, select: { id: true } });
  const ids = exams.map((e) => e.id);
  const attempts = await prisma.attempt.deleteMany({ where: { examId: { in: ids } } });
  await prisma.exam.deleteMany({ where: { id: { in: ids } } });
  await prisma.questionBank.deleteMany({ where: { name: "PILOT BANK" } });
  const users = (await prisma.user.findMany({ select: { id: true, username: true } })).filter((u) => PILOT_USER.test(u.username));
  await prisma.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  const pilotClass = await prisma.class.findUnique({ where: { name: "PILOT CLASS" }, select: { id: true } });
  if (pilotClass) await prisma.enrollment.deleteMany({ where: { classId: pilotClass.id } });
  await prisma.class.deleteMany({ where: { name: "PILOT CLASS" } });
  await prisma.subject.deleteMany({ where: { name: "PILOT SUBJECT" } });
  const pilotSession = await prisma.academicSession.findUnique({ where: { name: "PILOT SESSION" } });
  if (pilotSession) await prisma.academicSession.delete({ where: { id: pilotSession.id } }).catch(() => {});
  console.log(`Removed ${ids.length} pilot exam(s), ${attempts.count} attempt(s) and ${users.length} pilot account(s).`);
}

async function create() {
  const studentCount = Number(opt("students", "60"));
  const questionCount = Number(opt("questions", "40"));
  const minutes = Number(opt("minutes", "30"));
  if (!(studentCount >= 1 && studentCount <= 500 && questionCount >= 1 && questionCount <= 300 && minutes >= 1))
    throw new Error("Invalid --students / --questions / --minutes");

  const password = process.env.PILOT_PASSWORD || randomPassword();
  const hash = await hashPassword(password);

  // Use the school's current session; only create one when the database has none.
  let session = await prisma.academicSession.findFirst({ where: { isCurrent: true } });
  if (!session) session = await prisma.academicSession.create({ data: { name: "PILOT SESSION", isCurrent: true } });

  const klass = (await prisma.class.findUnique({ where: { name: "PILOT CLASS" } })) ?? (await prisma.class.create({ data: { name: "PILOT CLASS" } }));
  const subject = (await prisma.subject.findUnique({ where: { name: "PILOT SUBJECT" } })) ?? (await prisma.subject.create({ data: { name: "PILOT SUBJECT", code: "PLT" } }));

  const teacher = await prisma.user.upsert({
    where: { username: "pilot.teacher" },
    update: { passwordHash: hash, active: true, mustChangePassword: false, failedLogins: 0, lockedUntil: null },
    create: { username: "pilot.teacher", fullName: "Pilot Teacher", role: "TEACHER", passwordHash: hash, mustChangePassword: false },
  });
  await prisma.teacherAssignment.upsert({
    where: { teacherId_classId_subjectId: { teacherId: teacher.id, classId: klass.id, subjectId: subject.id } },
    update: {},
    create: { teacherId: teacher.id, classId: klass.id, subjectId: subject.id },
  });

  for (let i = 1; i <= studentCount; i++) {
    const username = `pilot${String(i).padStart(3, "0")}`;
    const u = await prisma.user.upsert({
      where: { username },
      update: { passwordHash: hash, active: true, mustChangePassword: false, failedLogins: 0, lockedUntil: null },
      create: { username, fullName: `Pilot Student ${i}`, role: "STUDENT", passwordHash: hash, mustChangePassword: false },
    });
    await prisma.enrollment.upsert({
      where: { studentId_academicSessionId: { studentId: u.id, academicSessionId: session.id } },
      update: { classId: klass.id },
      create: { studentId: u.id, classId: klass.id, academicSessionId: session.id },
    });
  }

  let term = await prisma.term.findFirst({ where: { academicSessionId: session.id } });
  if (!term) term = await prisma.term.create({ data: { name: "First Term", academicSessionId: session.id, isCurrent: true } });

  let bank = await prisma.questionBank.findFirst({ where: { name: "PILOT BANK", ownerId: teacher.id } });
  if (!bank) bank = await prisma.questionBank.create({ data: { name: "PILOT BANK", subjectId: subject.id, ownerId: teacher.id } });

  const essayCount = 2;
  const targetMcq = Math.max(2, questionCount - essayCount);
  const currentMcq = await prisma.question.count({ where: { bankId: bank.id, type: "MCQ" } });

  for (let n = currentMcq + 1; n <= targetMcq; n++) {
    const correct = crypto.randomInt(4);
    await prisma.question.create({
      data: {
        bankId: bank.id,
        type: "MCQ",
        text: `Pilot question ${n}: which option is correct?`,
        marks: 1,
        options: { create: [0, 1, 2, 3].map((p) => ({ text: `Option ${String.fromCharCode(65 + p)} for question ${n}`, isCorrect: p === correct, position: p })) },
      },
    });
  }

  const currentEssay = await prisma.question.count({ where: { bankId: bank.id, type: "ESSAY" } });
  for (let e = currentEssay + 1; e <= essayCount; e++) {
    await prisma.question.create({
      data: {
        bankId: bank.id,
        type: "ESSAY",
        text: `Pilot essay question ${e}: Explain in detail on your paper script the key concept and reasoning.`,
        marks: 5,
      },
    });
  }

  const mcqs = await prisma.question.findMany({
    where: { bankId: bank.id, type: "MCQ", archived: false },
    orderBy: { createdAt: "asc" },
    take: targetMcq,
    include: { options: { orderBy: { position: "asc" } } },
  });
  const essays = await prisma.question.findMany({
    where: { bankId: bank.id, type: "ESSAY", archived: false },
    orderBy: { createdAt: "asc" },
    take: essayCount,
    include: { options: { orderBy: { position: "asc" } } },
  });

  const questions = [...mcqs, ...essays];
  const now = Date.now();

  // 1. Create a Continuous Assessment (CA) completed earlier today (no window overlap with EXAM)
  const caExam = await prisma.exam.create({
    data: {
      title: `PILOT CA run ${new Date(now).toISOString().slice(0, 19).replace("T", " ")}`,
      kind: "CA",
      weightMarks: 20,
      instructions: "Pilot CA assessment for LAN testing.",
      subjectId: subject.id,
      termId: term.id,
      createdById: teacher.id,
      status: "PUBLISHED",
      publishedAt: new Date(now - 7200_000),
      startAt: new Date(now - 7200_000),
      endAt: new Date(now - 3600_000),
      durationMinutes: 20,
      calculator: "BASIC",
      resultRelease: "IMMEDIATE",
      totalMarks: mcqs.slice(0, 5).reduce((s, q) => s + q.marks, 0),
      classes: { create: [{ classId: klass.id }] },
      questions: {
        create: mcqs.slice(0, 5).map((q, position) => ({
          questionId: q.id,
          position,
          marks: q.marks,
          snapshot: {
            text: q.text,
            type: q.type,
            marks: q.marks,
            options: q.options.map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect, position: o.position })),
          },
        })),
      },
    },
  });

  // 2. Create the main active Examination (EXAM) open now (non-overlapping with CA)
  const exam = await prisma.exam.create({
    data: {
      title: `PILOT EXAM run ${new Date(now).toISOString().slice(0, 19).replace("T", " ")}`,
      kind: "EXAM",
      weightMarks: 60,
      instructions: "Pilot final examination for LAN testing with objective and essay sections.",
      subjectId: subject.id,
      termId: term.id,
      createdById: teacher.id,
      status: "PUBLISHED",
      publishedAt: new Date(now),
      startAt: new Date(now - 60_000),
      endAt: new Date(now + 8 * 3600_000),
      durationMinutes: minutes,
      calculator: "SCIENTIFIC",
      resultRelease: "AFTER_APPROVAL",
      totalMarks: questions.reduce((s, q) => s + q.marks, 0),
      classes: { create: [{ classId: klass.id }] },
      questions: {
        create: questions.map((q, position) => ({
          questionId: q.id,
          position,
          marks: q.marks,
          snapshot: {
            text: q.text,
            type: q.type,
            marks: q.marks,
            options: q.options.map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect, position: o.position })),
          },
        })),
      },
    },
  });

  console.log(`
Pilot data ready.
  CA Exam:   ${caExam.title} (CA, 20% weight, 5 questions, earlier window)
  Main Exam: ${exam.title}  (EXAM, 60% weight, ${questions.length} questions incl. 2 essays, calc: SCIENTIFIC)
  Main Exam ID: ${exam.id}
  Students:  pilot001 … pilot${String(studentCount).padStart(3, "0")}   (class "PILOT CLASS")
  Teacher:   pilot.teacher
  Password:  configured for all pilot accounts (value not displayed)

Next:
  node scripts/pilot/load-test.mjs --base http://127.0.0.1:3001 --students ${studentCount}  (PILOT_PASSWORD must remain set)
  npm run pilot:verify
  npm run pilot:seed -- --cleanup     (when the pilot is over)
`);
}

(args.includes("--cleanup") ? cleanup() : create())
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
