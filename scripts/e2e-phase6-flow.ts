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
const stamp = Date.now();
const teacherPassword = crypto.randomBytes(24).toString("base64url");
const studentPassword = crypto.randomBytes(24).toString("base64url");

function check(label: string, condition: unknown, evidence: string) {
  const pass = Boolean(condition);
  console.log(`${pass ? "PASS" : "FAIL"} ${label}: ${evidence}`);
  if (!pass) throw new Error(label);
}
function cookie(res: any) {
  const value = res.headers["set-cookie"];
  if (!value) throw new Error("Login did not set a session cookie");
  return value;
}
function future(ms: number) { return new Date(Date.now() + ms).toISOString(); }

async function main() {
  console.log("Phase 6 API flow (HTTP feature operations; Prisma used only for isolated fixtures and audit inspection)");
  await prisma.academicSession.updateMany({ where: { isCurrent: true }, data: { isCurrent: false } });
  const session = await prisma.academicSession.create({ data: { name: `Phase6 ${stamp}`, isCurrent: true } });
  const term = await prisma.term.create({ data: { name: "Phase 6 Term", academicSessionId: session.id, isCurrent: true } });
  const klass = await prisma.class.create({ data: { name: `Phase6 Class ${stamp}` } });
  const subject = await prisma.subject.create({ data: { name: `Phase6 Subject ${stamp}`, code: `P6${String(stamp).slice(-8)}` } });
  const teacher = await prisma.user.create({ data: { username: `p6.teacher.${stamp}`, fullName: "Phase Six Teacher", role: "TEACHER", passwordHash: await hashPassword(teacherPassword), active: true, mustChangePassword: false } });
  const student = await prisma.user.create({ data: { username: `p6.student.${stamp}`, fullName: `Phase Six Student ${stamp}`, role: "STUDENT", passwordHash: await hashPassword(studentPassword), active: true, mustChangePassword: false } });
  await prisma.teacherAssignment.create({ data: { teacherId: teacher.id, classId: klass.id, subjectId: subject.id } });
  await prisma.enrollment.create({ data: { studentId: student.id, classId: klass.id, academicSessionId: session.id } });
  const teacherCookie = cookie(await request(app).post("/api/auth/login").send({ username: teacher.username, password: teacherPassword, portal: "staff" }));
  const studentCookie = cookie(await request(app).post("/api/auth/login").send({ username: student.username, password: studentPassword, portal: "student" }));

  const bankRes = await request(app).post("/api/banks").set("Cookie", teacherCookie).send({ name: `Phase6 bank ${stamp}`, subjectId: subject.id });
  check("Teacher creates question bank", bankRes.status === 201 || bankRes.status === 200, `HTTP ${bankRes.status}`);
  const bankId = bankRes.body.id;
  const addQuestion = async (type: "MCQ" | "ESSAY", text: string) => {
    const res = await request(app).post(`/api/banks/${bankId}/questions`).set("Cookie", teacherCookie).send({
      type, text, marks: 2,
      options: type === "MCQ" ? [{ text: "4", isCorrect: false }, { text: "5", isCorrect: true }, { text: "6", isCorrect: false }] : [],
    });
    check(`Teacher creates ${type} question`, res.status === 201 || res.status === 200, `HTTP ${res.status}`);
    return res.body.id as string;
  };
  const mcq = await addQuestion("MCQ", `Phase 6 objective ${stamp}: 2 + 3 = ?`);
  const essay1 = await addQuestion("ESSAY", `Phase 6 essay one ${stamp}: explain your method.`);
  const essay2 = await addQuestion("ESSAY", `Phase 6 essay two ${stamp}: show another method.`);

  async function createExam(title: string, kind: "CA" | "EXAM", startAt: string, endAt: string, questions: string[], calculator: "NONE" | "BASIC" | "SCIENTIFIC" = "NONE", weightMarks = 60, includeInTermSheet = true) {
    const created = await request(app).post("/api/exams").set("Cookie", teacherCookie).send({
      title: `${title} ${stamp}`, kind, weightMarks, calculator, subjectId: subject.id, termId: includeInTermSheet ? term.id : null, classIds: [klass.id],
      startAt, endAt, durationMinutes: 30, shuffleQuestions: false, shuffleOptions: false,
      allowBacktrack: true, allowUnanswered: true, allowResume: true, resultRelease: "AFTER_APPROVAL", negativeMarking: false,
    });
    check(`${title} created`, created.status === 201, `HTTP ${created.status}`);
    const attached = await request(app).put(`/api/exams/${created.body.id}/questions`).set("Cookie", teacherCookie)
      .send({ items: questions.map((questionId) => ({ questionId, marks: 2 })) });
    check(`${title} questions attached`, attached.status === 200, `HTTP ${attached.status}, count ${attached.body.count}`);
    return created.body;
  }
  async function publish(exam: any) { return request(app).post(`/api/exams/${exam.id}/publish`).set("Cookie", teacherCookie); }

  const ca = await createExam("Phase 6 CA", "CA", future(2 * 3600_000), future(3 * 3600_000), [mcq], "NONE", 20);
  const caPublish = await publish(ca);
  check("Teacher publishes CA", caPublish.status === 200 && caPublish.body.ok === true, `HTTP ${caPublish.status}; totalMarks=${caPublish.body.totalMarks}`);

  const overlap = await createExam("Conflicting EXAM", "EXAM", future(2.5 * 3600_000), future(3.5 * 3600_000), [mcq]);
  const overlapPublish = await publish(overlap);
  check("Overlapping EXAM rejected with CA conflict", overlapPublish.status === 400 && /Scheduling conflict: Conflicting CA/.test(overlapPublish.body.error), `HTTP ${overlapPublish.status}; ${overlapPublish.body.error}`);

  const boundary = await createExam("Boundary EXAM", "EXAM", ca.endAt, future(4 * 3600_000), [mcq], "NONE", 60, false);
  const boundaryPublish = await publish(boundary);
  check("Adjacent window accepted at exact CA end", boundaryPublish.status === 200, `CA end=${ca.endAt}; EXAM start=${boundary.startAt}; HTTP ${boundaryPublish.status}`);

  const mainExam = await createExam("Live essay EXAM", "EXAM", new Date(Date.now() - 60_000).toISOString(), future(60 * 60_000), [mcq, essay1, essay2], "SCIENTIFIC", 60);
  const mainPublish = await publish(mainExam);
  check("Non-overlapping EXAM with MCQ and two essays published", mainPublish.status === 200 && mainPublish.body.ok, `HTTP ${mainPublish.status}; totalMarks=${mainPublish.body.totalMarks}`);
  const parallelExam = await createExam("Parallel EXAM", "EXAM", new Date(Date.now() - 60_000).toISOString(), future(60 * 60_000), [mcq], "NONE", 60, false);
  const parallelPublish = await publish(parallelExam);
  check("Second same-kind assessment published for active-attempt guard", parallelPublish.status === 200, `HTTP ${parallelPublish.status}`);

  const started = await request(app).post(`/api/student/exams/${mainExam.id}/start`).set("Cookie", studentCookie);
  check("Student starts published assessment", started.status === 201, `HTTP ${started.status}`);
  const secondStart = await request(app).post(`/api/student/exams/${parallelExam.id}/start`).set("Cookie", studentCookie);
  check("Active attempt prevents second assessment", secondStart.status === 409 && /active assessment in progress/.test(secondStart.body.error), `HTTP ${secondStart.status}; ${secondStart.body.error}`);
  const attemptId = started.body.attemptId;
  const state = await request(app).get(`/api/student/attempts/${attemptId}`).set("Cookie", studentCookie);
  const serialized = JSON.stringify(state.body);
  check("Student payload has essays, paper code, calculator, no correctness", state.status === 200 && state.body.questions.some((q: any) => q.type === "ESSAY") && Boolean(state.body.attempt.paperCode) && state.body.exam.calculator === "SCIENTIFIC" && !serialized.includes("isCorrect"), `paperCode=${state.body.attempt.paperCode}; calculator=${state.body.exam.calculator}; questionTypes=${state.body.questions.map((q: any) => q.type).join(",")}; isCorrect absent`);
  const mcqState = state.body.questions.find((q: any) => q.type === "MCQ");
  const rightOption = await prisma.examQuestion.findUniqueOrThrow({ where: { id: mcqState.id }, include: { question: { include: { options: true } } } });
  const correctId = rightOption.question.options.find((o) => o.isCorrect)!.id;
  await request(app).put(`/api/student/attempts/${attemptId}/answers/${mcqState.id}`).set("Cookie", studentCookie).send({ optionId: correctId, version: 1 });
  const submit = await request(app).post(`/api/student/attempts/${attemptId}/submit`).set("Cookie", studentCookie);
  check("Student submits assessment", submit.status === 200, `HTTP ${submit.status}; status=${submit.body.status}`);

  const code = state.body.attempt.paperCode as string;
  const searchCode = await request(app).get(`/api/exams/${mainExam.id}/essays/search`).query({ q: ` ${code.toLowerCase()} ` }).set("Cookie", teacherCookie);
  check("Teacher finds student by normalized paper code", searchCode.status === 200 && searchCode.body.results.some((r: any) => r.attemptId === attemptId), `HTTP ${searchCode.status}; query=' ${code.toLowerCase()} '; matches=${searchCode.body.results.length}`);
  const searchName = await request(app).get(`/api/exams/${mainExam.id}/essays/search`).query({ q: `Phase Six Student ${stamp}` }).set("Cookie", teacherCookie);
  check("Teacher finds student by name", searchName.status === 200 && searchName.body.results.some((r: any) => r.attemptId === attemptId), `HTTP ${searchName.status}; matches=${searchName.body.results.length}`);

  const essayEqs = await prisma.examQuestion.findMany({ where: { examId: mainExam.id, question: { type: "ESSAY" } }, orderBy: { position: "asc" } });
  const negative = await request(app).post(`/api/exams/${mainExam.id}/attempts/${attemptId}/essays/${essayEqs[0].id}`).set("Cookie", teacherCookie).send({ score: -1, comment: "invalid negative" });
  const above = await request(app).post(`/api/exams/${mainExam.id}/attempts/${attemptId}/essays/${essayEqs[0].id}`).set("Cookie", teacherCookie).send({ score: 3, comment: "invalid above max" });
  check("Negative essay mark rejected", negative.status === 400, `HTTP ${negative.status}; ${negative.body.error}`);
  check("Above-maximum essay mark rejected", above.status === 400, `HTTP ${above.status}; ${above.body.error}`);
  for (const [i, eq] of essayEqs.entries()) {
    const first = await request(app).post(`/api/exams/${mainExam.id}/attempts/${attemptId}/essays/${eq.id}`).set("Cookie", teacherCookie).send({ score: 1, comment: `mark ${i + 1}` });
    check(`Essay ${i + 1} initial mark saved`, first.status === 200, `HTTP ${first.status}; essayTotal=${first.body.essayScore}`);
    const second = await request(app).post(`/api/exams/${mainExam.id}/attempts/${attemptId}/essays/${eq.id}`).set("Cookie", teacherCookie).send({ score: 1.5, comment: `updated mark ${i + 1}` });
    check(`Essay ${i + 1} updated mark saved`, second.status === 200, `HTTP ${second.status}; essayTotal=${second.body.essayScore}`);
    const logs = await prisma.auditLog.findMany({ where: { action: "ESSAY_SCORED", details: { path: ["examQuestionId"], equals: eq.id } }, orderBy: { createdAt: "desc" }, take: 2 });
    const detail = logs.map((l) => l.details as any);
    check(`Essay ${i + 1} updates audit old/new values`, detail.length === 2 && detail[0].oldScore === 1 && detail[0].newScore === 1.5 && detail[1].oldScore === null && detail[1].newScore === 1, `latest old=${detail[0]?.oldScore} new=${detail[0]?.newScore}; initial old=${detail[1]?.oldScore} new=${detail[1]?.newScore}`);
  }

  // Withdraw the marks through the API is not supported; to exercise the pending guard first,
  // create a second submitted student attempt would require another student. The two-marked flow
  // is now complete; test the bulk skip semantics through a separate unmarked attempt fixture.
  const pendingStudent = await prisma.user.create({ data: { username: `p6.pending.${stamp}`, fullName: `Pending Essay ${stamp}`, role: "STUDENT", passwordHash: await hashPassword(studentPassword), active: true, mustChangePassword: false } });
  await prisma.enrollment.create({ data: { studentId: pendingStudent.id, classId: klass.id, academicSessionId: session.id } });
  const pendingCookie = cookie(await request(app).post("/api/auth/login").send({ username: pendingStudent.username, password: studentPassword, portal: "student" }));
  const pendingStart = await request(app).post(`/api/student/exams/${mainExam.id}/start`).set("Cookie", pendingCookie);
  const pendingAttemptId = pendingStart.body.attemptId;
  await request(app).post(`/api/student/attempts/${pendingAttemptId}/submit`).set("Cookie", pendingCookie);
  const bulkBlocked = await request(app).post(`/api/exams/${mainExam.id}/release-results`).set("Cookie", teacherCookie).send({ release: true });
  check("Bulk release reports skipped student with pending marks", bulkBlocked.status === 200 && bulkBlocked.body.skipped.some((s: any) => s.student === pendingStudent.username && s.reason === "Pending essay marking"), `HTTP ${bulkBlocked.status}; released=${bulkBlocked.body.count}; skipped=${JSON.stringify(bulkBlocked.body.skipped)}`);
  const pendingPerStudent = await request(app).post(`/api/exams/${mainExam.id}/attempts/${pendingAttemptId}/release`).set("Cookie", teacherCookie).send({ release: true });
  check("Pending student's per-student release remains blocked", pendingPerStudent.status === 400 && /pending essay marks/.test(pendingPerStudent.body.error), `HTTP ${pendingPerStudent.status}; ${pendingPerStudent.body.error}`);
  // Pending attempt is released only after every essay score is entered through the staff API.
  for (const eq of essayEqs) await request(app).post(`/api/exams/${mainExam.id}/attempts/${pendingAttemptId}/essays/${eq.id}`).set("Cookie", teacherCookie).send({ score: 0, comment: "paper reviewed" });
  const release = await request(app).post(`/api/exams/${mainExam.id}/release-results`).set("Cookie", teacherCookie).send({ release: true });
  check("Bulk release succeeds after all essays are marked", release.status === 200 && release.body.count === 2 && release.body.skipped.length === 0, `HTTP ${release.status}; released=${release.body.count}; skipped=${release.body.skipped.length}`);
  const studentResult = await request(app).get(`/api/student/attempts/${attemptId}`).set("Cookie", studentCookie);
  const result = studentResult.body.result;
  check("Student sees objective, essay and total after release", result?.released && result.objectiveScore === 2 && result.essayScore === 3 && result.score === 5, `released=${result?.released}; objective=${result?.objectiveScore}; essay=${result?.essayScore}; total=${result?.score}/${result?.totalMarks}`);

  const sheet = await request(app).get("/api/teaching/score-sheet").query({ classId: klass.id, subjectId: subject.id, termId: term.id }).set("Cookie", teacherCookie);
  const sheetStudent = sheet.body.students?.find((s: any) => s.studentId === student.id);
  const caRow = sheet.body.assessments?.find((e: any) => e.id === ca.id);
  const examRow = sheet.body.assessments?.find((e: any) => e.id === mainExam.id);
  check("Term score sheet includes CA and EXAM weights out of 100", sheet.status === 200 && caRow?.weightMarks === 20 && examRow?.weightMarks === 60, `HTTP ${sheet.status}; CA=${caRow?.weightMarks}; EXAM=${examRow?.weightMarks}; configured total=80`);
  check("Term score sheet warns when weights do not total 100", sheet.body.weightValidation?.valid === false && sheet.body.weightValidation?.warning, `valid=${sheet.body.weightValidation?.valid}; warning=${sheet.body.weightValidation?.warning}`);
  check("Term score sheet returns student score row", Boolean(sheetStudent), `student=${sheetStudent?.fullName}; termTotal=${sheetStudent?.termTotal}`);

  console.log(`Phase 6 summary: teacher=${teacher.username}; student=${student.username}; class=${klass.name}; examId=${mainExam.id}; paperCode=${code}`);
}

main().catch((error) => { console.error("Phase 6 API flow failed:", error instanceof Error ? error.message : "unknown error"); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
