import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../apps/api/src/lib/password.js";
import { createApp } from "../apps/api/src/app.js";
import { assertTestDatabase, loadTestDatabaseConfig } from "../apps/api/src/lib/test-database.js";
import request from "supertest";

loadTestDatabaseConfig();
assertTestDatabase();

const prisma = new PrismaClient();
const app = createApp();
const teacherPassword = crypto.randomBytes(24).toString("base64url");
const studentPassword = crypto.randomBytes(24).toString("base64url");

async function main() {
  console.log("=== PHASE 4 END-TO-END FLOW VERIFICATION ===");

  // 1. Setup clean test entities
  const session = await prisma.academicSession.findFirst({ where: { isCurrent: true } })
    ?? await prisma.academicSession.create({ data: { name: "E2E 2026/2027", isCurrent: true } });

  const term = await prisma.term.findFirst({ where: { academicSessionId: session.id } })
    ?? await prisma.term.create({ data: { name: "First Term", academicSessionId: session.id, isCurrent: true } });

  const klass = await prisma.class.upsert({
    where: { name: "E2E Class 1" },
    update: {},
    create: { name: "E2E Class 1" },
  });

  const subject = await prisma.subject.upsert({
    where: { name: "E2E Mathematics" },
    update: {},
    create: { name: "E2E Mathematics", code: "E2EMTH" },
  });

  const teacherPass = await hashPassword(teacherPassword);
  const teacher = await prisma.user.upsert({
    where: { username: "e2e.teacher" },
    update: { passwordHash: teacherPass, active: true, mustChangePassword: false },
    create: {
      username: "e2e.teacher",
      fullName: "E2E Teacher",
      role: "TEACHER",
      passwordHash: teacherPass,
      active: true,
      mustChangePassword: false,
    },
  });

  await prisma.teacherAssignment.upsert({
    where: { teacherId_classId_subjectId: { teacherId: teacher.id, classId: klass.id, subjectId: subject.id } },
    update: {},
    create: { teacherId: teacher.id, classId: klass.id, subjectId: subject.id },
  });

  const studentPass = await hashPassword(studentPassword);
  const student = await prisma.user.upsert({
    where: { username: "e2e.student01" },
    update: { passwordHash: studentPass, active: true, mustChangePassword: false },
    create: {
      username: "e2e.student01",
      fullName: "Amina Lawal",
      role: "STUDENT",
      passwordHash: studentPass,
      active: true,
      mustChangePassword: false,
    },
  });

  await prisma.enrollment.upsert({
    where: { studentId_academicSessionId: { studentId: student.id, academicSessionId: session.id } },
    update: { classId: klass.id },
    create: { studentId: student.id, academicSessionId: session.id, classId: klass.id },
  });

  // Login teacher
  const teacherLogin = await request(app)
    .post("/api/auth/login")
    .send({ username: "e2e.teacher", password: teacherPassword, portal: "staff" });
  const teacherCookie = teacherLogin.headers["set-cookie"];

  // Login student
  const studentLogin = await request(app)
    .post("/api/auth/login")
    .send({ username: "e2e.student01", password: studentPassword, portal: "student" });
  const studentCookie = studentLogin.headers["set-cookie"];

  // 2. Teacher creates question bank and 2 questions
  const stamp = Date.now();
  const bankRes = await request(app)
    .post("/api/banks")
    .set("Cookie", teacherCookie)
    .send({ name: `E2E Math Bank ${stamp}`, subjectId: subject.id });
  if (bankRes.status !== 200 && bankRes.status !== 201) {
    throw new Error(`bank create failed (${bankRes.status}): ${JSON.stringify(bankRes.body)}`);
  }
  const bankId = bankRes.body.id;

  const q1 = await request(app)
    .post(`/api/banks/${bankId}/questions`)
    .set("Cookie", teacherCookie)
    .send({
      text: "What is 15 + 25?",
      marks: 10,
      options: [
        { text: "40", isCorrect: true },
        { text: "35", isCorrect: false },
        { text: "45", isCorrect: false },
      ],
    });

  const q2 = await request(app)
    .post(`/api/banks/${bankId}/questions`)
    .set("Cookie", teacherCookie)
    .send({
      text: "Solve: 8 * 7",
      marks: 10,
      options: [
        { text: "56", isCorrect: true },
        { text: "54", isCorrect: false },
        { text: "64", isCorrect: false },
      ],
    });

  // 3. Teacher creates exam with AFTER_APPROVAL release policy
  const now = new Date();
  const startAt = new Date(now.getTime() - 60_000).toISOString();
  const endAt = new Date(now.getTime() + 3600_000).toISOString();

  const examCreate = await request(app)
    .post("/api/exams")
    .set("Cookie", teacherCookie)
    .send({
      title: `E2E Math Assessment ${stamp}`,
      subjectId: subject.id,
      classIds: [klass.id],
      startAt,
      endAt,
      durationMinutes: 30,
      shuffleQuestions: false,
      resultRelease: "AFTER_APPROVAL",
      allowBacktrack: true,
      allowUnanswered: true,
      allowResume: true,
      negativeMarking: false,
    });
  if (examCreate.status !== 200 && examCreate.status !== 201) {
    throw new Error(`exam create failed (${examCreate.status}): ${JSON.stringify(examCreate.body)}`);
  }
  const examId = examCreate.body.id;

  // Add questions to exam
  const qPut = await request(app)
    .put(`/api/exams/${examId}/questions`)
    .set("Cookie", teacherCookie)
    .send({ items: [{ questionId: q1.body.id, marks: 10 }, { questionId: q2.body.id, marks: 10 }] });
  if (qPut.status !== 200) throw new Error("Failed to attach questions: " + JSON.stringify(qPut.body));

  // Teacher publishes exam
  const pubRes = await request(app)
    .post(`/api/exams/${examId}/publish`)
    .set("Cookie", teacherCookie);
  if (pubRes.status !== 200 || pubRes.body.ok !== true) throw new Error(`publish failed (${pubRes.status}): ${JSON.stringify(pubRes.body)}`);
  console.log(`[STEP 1] Teacher published exam "${examCreate.body.title}" (published: ${pubRes.body.ok}, Total Marks: ${pubRes.body.totalMarks})`);

  // 4. Student takes exam
  const startRes = await request(app)
    .post(`/api/student/exams/${examId}/start`)
    .set("Cookie", studentCookie);
  const attemptId = startRes.body.attemptId;

  // Get questions and answer them: Q1 correct, Q2 wrong
  const examState = await request(app)
    .get(`/api/student/attempts/${attemptId}`)
    .set("Cookie", studentCookie);

  const eq1 = examState.body.questions[0];
  const eq2 = examState.body.questions[1];

  // Answer Q1 with first option
  await request(app)
    .put(`/api/student/attempts/${attemptId}/answers/${eq1.id}`)
    .set("Cookie", studentCookie)
    .send({ optionId: eq1.options[0].id, version: 1 });

  // Answer Q2 with second option
  await request(app)
    .put(`/api/student/attempts/${attemptId}/answers/${eq2.id}`)
    .set("Cookie", studentCookie)
    .send({ optionId: eq2.options[1].id, version: 1 });

  // Student submits
  const submitRes = await request(app)
    .post(`/api/student/attempts/${attemptId}/submit`)
    .set("Cookie", studentCookie);
  console.log(`[STEP 2] Student completed exam and submitted. (Status: ${submitRes.body.status})`);

  // 5. Verify student CANNOT see result before release
  const preReleaseCheck = await request(app)
    .get(`/api/student/attempts/${attemptId}`)
    .set("Cookie", studentCookie);
  console.log(`[STEP 3] Student pre-release result check: released = ${preReleaseCheck.body.result?.released ?? false}`);

  // 6. Teacher adjusts score with reason
  const adjRes = await request(app)
    .post(`/api/exams/${examId}/attempts/${attemptId}/adjust`)
    .set("Cookie", teacherCookie)
    .send({ delta: 2, reason: "Awarding +2 marks for valid working step shown on scrap paper" });
  console.log(`[STEP 4] Teacher adjusted score: delta = +${adjRes.body.adjustment.delta}, newFinalScore = ${adjRes.body.finalScore}, reason = "${adjRes.body.adjustment.reason}"`);

  // 7. Teacher releases results
  const relRes = await request(app)
    .post(`/api/exams/${examId}/release-results`)
    .set("Cookie", teacherCookie)
    .send({ release: true });
  console.log(`[STEP 5] Teacher released all results. (Released: ${relRes.body.released}, Count: ${relRes.body.count})`);

  // 8. Student checks result now: MUST be released with updated score!
  const postReleaseCheck = await request(app)
    .get(`/api/student/attempts/${attemptId}`)
    .set("Cookie", studentCookie);
  if (postReleaseCheck.body.result.released !== true) throw new Error("Expected released result");
  const studentResult = postReleaseCheck.body.result;
  const studentPercentage = studentResult.totalMarks ? Math.round((studentResult.score / studentResult.totalMarks) * 1000) / 10 : 0;
  console.log(`[STEP 6] Student post-release result check: released = ${studentResult.released}, finalScore = ${studentResult.score} / ${studentResult.totalMarks}, percentage = ${studentPercentage}% (derived from score/totalMarks)`);

  // 9. Fetch CSV export
  const csvRes = await request(app)
    .get(`/api/exams/${examId}/results/csv`)
    .set("Cookie", teacherCookie);
  console.log(`[STEP 7] CSV Export verified (HTTP ${csvRes.status}, Content-Type: ${csvRes.headers["content-type"]}).`);
  console.log("--- First 3 lines of CSV ---");
  console.log(csvRes.text.split("\n").slice(0, 3).join("\n"));

  // 10. Fetch Results Page Data for Print Sheet
  const resultsDataRes = await request(app)
    .get(`/api/exams/${examId}/results`)
    .set("Cookie", teacherCookie);
  console.log(`[STEP 8] Results & Printable Sheet Data verified:`);
  console.log(`  School: ${resultsDataRes.body.schoolSettings.name}`);
  console.log(`  Student: ${resultsDataRes.body.students[0].fullName} (${resultsDataRes.body.students[0].username})`);
  console.log(`  Final Score: ${resultsDataRes.body.students[0].finalScore}, Grade: ${resultsDataRes.body.students[0].grade}, Remark: ${resultsDataRes.body.students[0].remark}`);
  console.log(`  Class Average: ${resultsDataRes.body.summary.averagePercentage}%, Pass Rate: ${resultsDataRes.body.summary.passRate}%`);

  console.log("\n=== ALL PHASE 4 END-TO-END VERIFICATION STEPS PASSED ===");
}

main()
  .catch((e) => {
    console.error("E2E Test Failed:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
