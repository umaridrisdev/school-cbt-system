import { Router, type Request, type Response } from "express";
import {
  examCreateSchema,
  examQuestionsSchema,
  examUpdateSchema,
  randomPickSchema,
  releaseResultsSchema,
  scoreAdjustmentSchema,
  retakeAttemptSchema,
  saveEssayScoreSchema,
  csvFileSchema,
  manualAssessmentSchema,
  manualAssessmentScoresSchema,
  checkAssessmentOverlap,
  validateTermWeights,
  normalizePaperCode,
  normalizeGradingScale,
  gradeFor,
  calculateFinalScore,
  calculateExamSummary,
  calculateQuestionStats,
  type ExamKind,
} from "@cbt/shared";
import { prisma } from "../lib/db.js";
import { requireRole } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { canUseSubject, forbiddenClasses, randomShuffle, teachingScope } from "../lib/access.js";
import { parse, wrap } from "../lib/http.js";
import { finalizeAttempt } from "../lib/attempts.js";
import { parseImportCsv } from "../lib/csv-import.js";

const staff = requireRole("ADMIN", "TEACHER");

async function canManageManualAssessment(user: NonNullable<Request["user"]>, classId: string, subjectId: string) {
  if (user.role === "ADMIN") return true;
  return Boolean(await prisma.teacherAssignment.findFirst({ where: { teacherId: user.id, classId, subjectId } }));
}

/** What the current user may pick when building banks and exams. */
export const teachingRouter = Router();

teachingRouter.get(
  "/options",
  staff,
  wrap(async (req, res) => {
    const scope = await teachingScope(req.user!);
    const [subjects, classes, terms] = await Promise.all([
      prisma.subject.findMany({ orderBy: { name: "asc" } }),
      prisma.class.findMany({ orderBy: { name: "asc" } }),
      prisma.term.findMany({ include: { academicSession: true }, orderBy: [{ academicSession: { name: "desc" } }, { name: "asc" }] }),
    ]);
    res.json({
      subjects: scope.all ? subjects : subjects.filter((s) => scope.subjectIds.has(s.id)),
      classes: scope.all ? classes : classes.filter((c) => scope.rows.some((r) => r.classId === c.id)),
      pairs: scope.all ? null : scope.rows,
      terms: terms.map((t) => ({ id: t.id, name: `${t.academicSession.name} · ${t.name}`, isCurrent: t.isCurrent })),
    });
  })
);

teachingRouter.post(
  "/manual-assessments",
  staff,
  wrap(async (req, res) => {
    const input = parse(manualAssessmentSchema, req.body);
    if (!(await canManageManualAssessment(req.user!, input.classId, input.subjectId)))
      return res.status(403).json({ error: "You are not assigned to this class and subject" });
    const [klass, subject, term] = await Promise.all([
      prisma.class.findUnique({ where: { id: input.classId }, select: { id: true } }),
      prisma.subject.findUnique({ where: { id: input.subjectId }, select: { id: true } }),
      prisma.term.findUnique({ where: { id: input.termId }, select: { id: true } }),
    ]);
    if (!klass || !subject || !term) return res.status(404).json({ error: "Class, subject, or term not found" });
    const duplicate = await prisma.manualAssessment.findFirst({
      where: { classId: input.classId, subjectId: input.subjectId, termId: input.termId, title: input.title },
    });
    if (duplicate) return res.status(409).json({ error: "An offline assessment with this title already exists for this class, subject, and term" });

    const assessment = await prisma.manualAssessment.create({ data: { ...input, createdById: req.user!.id } });
    await audit(req, "MANUAL_ASSESSMENT_CREATED", "ManualAssessment", assessment.id, {
      title: assessment.title, classId: assessment.classId, subjectId: assessment.subjectId,
      termId: assessment.termId, maxMarks: assessment.maxMarks, weightMarks: assessment.weightMarks,
    });
    res.status(201).json(assessment);
  })
);

teachingRouter.put(
  "/manual-assessments/:id/scores",
  staff,
  wrap(async (req, res) => {
    const { scores } = parse(manualAssessmentScoresSchema, req.body);
    const assessment = await prisma.manualAssessment.findUnique({
      where: { id: req.params.id }, include: { term: { select: { academicSessionId: true } } },
    });
    if (!assessment) return res.status(404).json({ error: "Offline assessment not found" });
    if (!(await canManageManualAssessment(req.user!, assessment.classId, assessment.subjectId)))
      return res.status(403).json({ error: "You are not assigned to this class and subject" });
    if (scores.some((entry) => entry.score > assessment.maxMarks))
      return res.status(400).json({ error: `A score cannot exceed ${assessment.maxMarks} marks` });
    const studentIds = scores.map((entry) => entry.studentId);
    if (new Set(studentIds).size !== studentIds.length)
      return res.status(400).json({ error: "A student appears more than once in the score submission" });
    const enrollmentCount = await prisma.enrollment.count({
      where: { classId: assessment.classId, academicSessionId: assessment.term.academicSessionId, studentId: { in: studentIds } },
    });
    if (enrollmentCount !== studentIds.length)
      return res.status(400).json({ error: "One or more students are not enrolled in this class for the selected term" });

    await prisma.$transaction(scores.map((entry) => prisma.manualAssessmentScore.upsert({
      where: { assessmentId_studentId: { assessmentId: assessment.id, studentId: entry.studentId } },
      create: { assessmentId: assessment.id, studentId: entry.studentId, score: entry.score, updatedById: req.user!.id },
      update: { score: entry.score, updatedById: req.user!.id },
    })));
    await audit(req, "MANUAL_ASSESSMENT_SCORES_SAVED", "ManualAssessment", assessment.id, { count: scores.length });
    res.json({ saved: scores.length });
  })
);

teachingRouter.post(
  "/manual-assessments/:id/import",
  staff,
  wrap(async (req, res) => {
    const { csv } = parse(csvFileSchema, req.body);
    let rows: Record<string, string>[];
    try {
      rows = parseImportCsv(csv, (header) => header.toLowerCase().replace(/[\s_-]+/g, ""));
    } catch {
      return res.status(400).json({ error: "Could not read the CSV file. Check the header row and commas." });
    }
    if (rows.length > 500) return res.status(400).json({ error: "Import at most 500 student scores at a time" });
    const assessment = await prisma.manualAssessment.findUnique({
      where: { id: req.params.id }, include: { term: { select: { academicSessionId: true } } },
    });
    if (!assessment) return res.status(404).json({ error: "Offline assessment not found" });
    if (!(await canManageManualAssessment(req.user!, assessment.classId, assessment.subjectId)))
      return res.status(403).json({ error: "You are not assigned to this class and subject" });

    const enrollments = await prisma.enrollment.findMany({
      where: { classId: assessment.classId, academicSessionId: assessment.term.academicSessionId },
      include: { student: { select: { id: true, username: true } } },
    });
    const byUsername = new Map(enrollments.map(({ student }) => [student.username.trim().toLowerCase(), student.id]));
    const seen = new Set<string>();
    const valid: { studentId: string; score: number }[] = [];
    const skipped: { row: number; reason: string }[] = [];
    for (const [index, row] of rows.entries()) {
      const username = (row.username || row.regno || row.admissionnumber || "").trim().toLowerCase();
      const studentId = byUsername.get(username);
      const score = Number(row.score || row.mark || row.marks);
      if (!username || !studentId) { skipped.push({ row: index + 2, reason: "Student username not found in this class" }); continue; }
      if (seen.has(studentId)) { skipped.push({ row: index + 2, reason: "Student appears more than once" }); continue; }
      if (!Number.isFinite(score) || score < 0 || score > assessment.maxMarks) {
        skipped.push({ row: index + 2, reason: `Score must be between 0 and ${assessment.maxMarks}` });
        continue;
      }
      seen.add(studentId);
      valid.push({ studentId, score });
    }
    if (valid.length) {
      await prisma.$transaction(valid.map((entry) => prisma.manualAssessmentScore.upsert({
        where: { assessmentId_studentId: { assessmentId: assessment.id, studentId: entry.studentId } },
        create: { assessmentId: assessment.id, studentId: entry.studentId, score: entry.score, updatedById: req.user!.id },
        update: { score: entry.score, updatedById: req.user!.id },
      })));
    }
    await audit(req, "MANUAL_ASSESSMENT_SCORES_IMPORTED", "ManualAssessment", assessment.id, { createdOrUpdated: valid.length, skipped: skipped.length });
    res.status(201).json({ saved: valid.length, skipped });
  })
);

// ---- Term Score Sheet (CA + Exam per class & subject & term) ----
teachingRouter.get(
  "/score-sheet",
  staff,
  wrap(async (req, res) => {
    const { classId, subjectId, termId } = req.query;
    if (!classId || !subjectId || !termId) {
      return res.status(400).json({ error: "classId, subjectId and termId are required" });
    }

    const [klass, subject, term, school] = await Promise.all([
      prisma.class.findUnique({ where: { id: String(classId) } }),
      prisma.subject.findUnique({ where: { id: String(subjectId) } }),
      prisma.term.findUnique({ where: { id: String(termId) }, include: { academicSession: true } }),
      prisma.schoolSettings.findUnique({ where: { id: 1 } }),
    ]);
    if (!klass || !subject || !term) return res.status(404).json({ error: "Class, subject, or term not found" });

    if (req.user!.role !== "ADMIN") {
      const allowed = await prisma.teacherAssignment.findFirst({
        where: { teacherId: req.user!.id, classId: klass.id, subjectId: subject.id },
      });
      if (!allowed) return res.status(403).json({ error: "You are not assigned to this class and subject" });
    }

    const enrollments = await prisma.enrollment.findMany({
      where: { classId: klass.id, academicSessionId: term.academicSessionId },
      include: { student: { select: { id: true, username: true, fullName: true } } },
      orderBy: { student: { fullName: "asc" } },
    });

    const exams = await prisma.exam.findMany({
      where: {
        subjectId: subject.id,
        termId: term.id,
        classes: { some: { classId: klass.id } },
        status: { in: ["PUBLISHED", "CLOSED"] },
      },
      orderBy: [{ kind: "asc" }, { startAt: "asc" }],
      select: { id: true, title: true, kind: true, weightMarks: true, totalMarks: true },
    });

    const manualAssessments = await prisma.manualAssessment.findMany({
      where: { classId: klass.id, subjectId: subject.id, termId: term.id },
      include: { scores: true },
      orderBy: { createdAt: "asc" },
    });

    const termComments = await prisma.studentTermComment.findMany({
      where: { classId: klass.id, subjectId: subject.id, termId: term.id },
      select: { studentId: true, comment: true },
    });
    const commentsByStudent = new Map(termComments.map((entry) => [entry.studentId, entry.comment]));

    const assessmentColumns = [
      ...exams.map((exam) => ({ ...exam, source: "ONLINE" as const })),
      ...manualAssessments.map((assessment) => ({
        id: assessment.id, title: assessment.title, kind: "CA" as const,
        weightMarks: assessment.weightMarks, totalMarks: assessment.maxMarks, source: "MANUAL" as const,
      })),
    ];
    const weightValidation = validateTermWeights(assessmentColumns);

    const attempts = await prisma.attempt.findMany({
      where: { examId: { in: exams.map((e) => e.id) }, status: { in: ["SUBMITTED", "EXPIRED"] } },
      include: { adjustments: true, essayScores: true },
    });

    const scale = normalizeGradingScale(school?.gradingScale);

    const students = enrollments.map((en) => {
      const st = en.student;
      const scores: Record<string, { rawScore: number; maxMarks: number; weightedMarks: number; entered?: boolean }> = {};
      let termTotal = 0;

      for (const ex of exams) {
        const studentAttempts = attempts.filter((a) => a.examId === ex.id && a.studentId === st.id);
        const bestAttempt = studentAttempts.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
        if (bestAttempt && bestAttempt.score != null) {
          const raw = calculateFinalScore(bestAttempt.score, bestAttempt.adjustments, ex.totalMarks);
          const max = ex.totalMarks || 1;
          const weighted = Math.round(((raw / max) * ex.weightMarks) * 10) / 10;
          scores[ex.id] = { rawScore: raw, maxMarks: ex.totalMarks, weightedMarks: weighted };
          termTotal += weighted;
        } else {
          scores[ex.id] = { rawScore: 0, maxMarks: ex.totalMarks, weightedMarks: 0 };
        }
      }

      for (const assessment of manualAssessments) {
        const enteredScore = assessment.scores.find((score) => score.studentId === st.id);
        const raw = enteredScore?.score ?? 0;
        const weighted = Math.round(((raw / assessment.maxMarks) * assessment.weightMarks) * 10) / 10;
        scores[assessment.id] = {
          rawScore: raw,
          maxMarks: assessment.maxMarks,
          weightedMarks: weighted,
          entered: Boolean(enteredScore),
        };
        termTotal += weighted;
      }

      termTotal = Math.round(termTotal * 10) / 10;
      const { grade, remark } = gradeFor(termTotal, scale);

      return {
        studentId: st.id,
        username: st.username,
        fullName: st.fullName,
        scores,
        termTotal,
        grade,
        remark,
        teacherComment: commentsByStudent.get(st.id) ?? "",
      };
    });

    res.json({
      school: { name: school?.name || "Your School", motto: school?.motto, address: school?.address, logoVersion: school?.logoVersion || 0 },
      class: { id: klass.id, name: klass.name },
      subject: { id: subject.id, name: subject.name, code: subject.code },
      term: { id: term.id, name: term.name, session: term.academicSession.name },
      exams: assessmentColumns,
      assessments: assessmentColumns,
      weightValidation,
      students,
    });
  })
);

// Full student record for one class and academic term, across all assigned subjects.
teachingRouter.get(
  "/student-term-record",
  staff,
  wrap(async (req, res) => {
    const classId = typeof req.query.classId === "string" ? req.query.classId : "";
    const termId = typeof req.query.termId === "string" ? req.query.termId : "";
    const studentId = typeof req.query.studentId === "string" ? req.query.studentId : "";
    if (!classId || !termId) return res.status(400).json({ error: "classId and termId are required" });

    const [klass, term, school] = await Promise.all([
      prisma.class.findUnique({ where: { id: classId } }),
      prisma.term.findUnique({ where: { id: termId }, include: { academicSession: true } }),
      prisma.schoolSettings.findUnique({ where: { id: 1 } }),
    ]);
    if (!klass || !term) return res.status(404).json({ error: "Class or term not found" });

    const assigned = req.user!.role === "ADMIN"
      ? null
      : await prisma.teacherAssignment.findMany({ where: { teacherId: req.user!.id, classId }, select: { subjectId: true } });
    if (assigned && assigned.length === 0) return res.status(403).json({ error: "You are not assigned to this class" });
    const permittedSubjectIds = assigned ? assigned.map((row) => row.subjectId) : undefined;

    const enrollments = await prisma.enrollment.findMany({
      where: { classId, academicSessionId: term.academicSessionId, ...(studentId ? { studentId } : {}) },
      include: { student: { select: { id: true, username: true, fullName: true } } },
      orderBy: { student: { fullName: "asc" } },
    });
    if (studentId && !enrollments.length) return res.status(404).json({ error: "Student is not enrolled in this class for the selected term" });
    if (!studentId) return res.json({ class: { id: klass.id, name: klass.name }, term: { id: term.id, name: term.name, session: term.academicSession.name }, students: enrollments.map(({ student }) => student) });

    const [exams, manualAssessments] = await Promise.all([
      prisma.exam.findMany({
        where: { termId, status: { in: ["PUBLISHED", "CLOSED"] }, classes: { some: { classId } }, ...(permittedSubjectIds ? { subjectId: { in: permittedSubjectIds } } : {}) },
        include: { subject: { select: { id: true, name: true, code: true } } },
        orderBy: [{ subject: { name: "asc" } }, { kind: "asc" }, { startAt: "asc" }],
      }),
      prisma.manualAssessment.findMany({
        where: { classId, termId, ...(permittedSubjectIds ? { subjectId: { in: permittedSubjectIds } } : {}) },
        include: { subject: { select: { id: true, name: true, code: true } }, scores: { where: { studentId } } },
        orderBy: [{ subject: { name: "asc" } }, { createdAt: "asc" }],
      }),
    ]);
    const examAttempts = await prisma.attempt.findMany({
      where: { studentId, examId: { in: exams.map((exam) => exam.id) }, status: { in: ["SUBMITTED", "EXPIRED"] } },
      include: { adjustments: true },
    });
    const subjects = new Map<string, { subject: { id: string; name: string; code: string | null }; assessments: { id: string; title: string; kind: "CA" | "EXAM"; source: "ONLINE" | "MANUAL"; rawScore: number; maxMarks: number; weightMarks: number; weightedMarks: number; entered: boolean }[]; comment: string; total: number; grade: string; remark: string }>();
    const subjectRow = (subject: { id: string; name: string; code: string | null }) => {
      let row = subjects.get(subject.id);
      if (!row) { row = { subject, assessments: [], comment: "", total: 0, grade: "", remark: "" }; subjects.set(subject.id, row); }
      return row;
    };
    for (const exam of exams) {
      const row = subjectRow(exam.subject);
      const bestAttempt = examAttempts.filter((attempt) => attempt.examId === exam.id).sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
      const rawScore = bestAttempt?.score == null ? 0 : calculateFinalScore(bestAttempt.score, bestAttempt.adjustments, exam.totalMarks);
      const weightedMarks = exam.totalMarks > 0 ? Math.round((rawScore / exam.totalMarks * exam.weightMarks) * 10) / 10 : 0;
      row.assessments.push({ id: exam.id, title: exam.title, kind: exam.kind, source: "ONLINE", rawScore, maxMarks: exam.totalMarks, weightMarks: exam.weightMarks, weightedMarks, entered: Boolean(bestAttempt) });
    }
    for (const assessment of manualAssessments) {
      const row = subjectRow(assessment.subject);
      const score = assessment.scores[0];
      const rawScore = score?.score ?? 0;
      const weightedMarks = assessment.maxMarks > 0 ? Math.round((rawScore / assessment.maxMarks * assessment.weightMarks) * 10) / 10 : 0;
      row.assessments.push({ id: assessment.id, title: assessment.title, kind: "CA", source: "MANUAL", rawScore, maxMarks: assessment.maxMarks, weightMarks: assessment.weightMarks, weightedMarks, entered: Boolean(score) });
    }
    const comments = await prisma.studentTermComment.findMany({ where: { studentId, classId, termId, ...(permittedSubjectIds ? { subjectId: { in: permittedSubjectIds } } : {}) }, select: { subjectId: true, comment: true } });
    for (const comment of comments) { const row = subjects.get(comment.subjectId); if (row) row.comment = comment.comment; }
    const gradingScale = normalizeGradingScale(school?.gradingScale);
    const subjectResults = [...subjects.values()].sort((a, b) => a.subject.name.localeCompare(b.subject.name)).map((row) => {
      row.assessments.sort((a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title));
      row.total = Math.round(row.assessments.reduce((sum, assessment) => sum + assessment.weightedMarks, 0) * 10) / 10;
      const result = gradeFor(row.total, gradingScale);
      row.grade = result.grade; row.remark = result.remark;
      return row;
    });
    const average = subjectResults.length ? Math.round(subjectResults.reduce((sum, row) => sum + row.total, 0) / subjectResults.length * 10) / 10 : 0;
    const overall = gradeFor(average, gradingScale);
    res.json({
      school: { name: school?.name || "Your School", motto: school?.motto, address: school?.address, logoVersion: school?.logoVersion || 0 },
      class: { id: klass.id, name: klass.name },
      term: { id: term.id, name: term.name, session: term.academicSession.name },
      student: enrollments[0].student,
      subjects: subjectResults,
      average,
      overallGrade: overall.grade,
      overallRemark: overall.remark,
    });
  })
);

teachingRouter.put(
  "/score-sheet/comment",
  staff,
  wrap(async (req, res) => {
    const { studentId, classId, subjectId, termId, comment } = req.body ?? {};
    if ([studentId, classId, subjectId, termId].some((value) => typeof value !== "string" || !value) || typeof comment !== "string" || comment.length > 1000)
      return res.status(400).json({ error: "Student, class, subject, term, and a comment of at most 1000 characters are required" });
    if (!(await canManageManualAssessment(req.user!, classId, subjectId)))
      return res.status(403).json({ error: "You are not assigned to this class and subject" });
    const term = await prisma.term.findUnique({ where: { id: termId }, select: { academicSessionId: true } });
    if (!term) return res.status(404).json({ error: "Term not found" });
    const enrollment = await prisma.enrollment.findFirst({ where: { studentId, classId, academicSessionId: term.academicSessionId } });
    if (!enrollment) return res.status(400).json({ error: "Student is not enrolled in this class for the selected term" });
    const where = { studentId_classId_subjectId_termId: { studentId, classId, subjectId, termId } };
    const cleanComment = comment.trim();
    if (!cleanComment) {
      await prisma.studentTermComment.deleteMany({ where: { studentId, classId, subjectId, termId } });
      return res.json({ saved: true });
    }
    await prisma.studentTermComment.upsert({
      where,
      create: { studentId, classId, subjectId, termId, comment: cleanComment, updatedById: req.user!.id },
      update: { comment: cleanComment, updatedById: req.user!.id },
    });
    await audit(req, "STUDENT_TERM_COMMENT_SAVED", "StudentTermComment", studentId, { classId, subjectId, termId });
    res.json({ saved: true });
  })
);

teachingRouter.get(
  "/score-sheet/csv",
  staff,
  wrap(async (req, res) => {
    const { classId, subjectId, termId } = req.query;
    if (!classId || !subjectId || !termId) {
      return res.status(400).json({ error: "classId, subjectId and termId are required" });
    }

    const [klass, subject, term, school] = await Promise.all([
      prisma.class.findUnique({ where: { id: String(classId) } }),
      prisma.subject.findUnique({ where: { id: String(subjectId) } }),
      prisma.term.findUnique({ where: { id: String(termId) }, include: { academicSession: true } }),
      prisma.schoolSettings.findUnique({ where: { id: 1 } }),
    ]);
    if (!klass || !subject || !term) return res.status(404).json({ error: "Not found" });

    if (req.user!.role !== "ADMIN") {
      const allowed = await prisma.teacherAssignment.findFirst({ where: { teacherId: req.user!.id, classId: klass.id, subjectId: subject.id } });
      if (!allowed) return res.status(403).json({ error: "You are not assigned to this class and subject" });
    }

    const enrollments = await prisma.enrollment.findMany({
      where: { classId: klass.id, academicSessionId: term.academicSessionId },
      include: { student: { select: { id: true, username: true, fullName: true } } },
      orderBy: { student: { fullName: "asc" } },
    });

    const exams = await prisma.exam.findMany({
      where: {
        subjectId: subject.id,
        termId: term.id,
        classes: { some: { classId: klass.id } },
        status: { in: ["PUBLISHED", "CLOSED"] },
      },
      orderBy: [{ kind: "asc" }, { startAt: "asc" }],
      select: { id: true, title: true, kind: true, weightMarks: true, totalMarks: true },
    });
    const manualAssessments = await prisma.manualAssessment.findMany({
      where: { classId: klass.id, subjectId: subject.id, termId: term.id },
      include: { scores: true },
      orderBy: { createdAt: "asc" },
    });

    const attempts = await prisma.attempt.findMany({
      where: { examId: { in: exams.map((e) => e.id) }, status: { in: ["SUBMITTED", "EXPIRED"] } },
      include: { adjustments: true, essayScores: true },
    });

    const scale = normalizeGradingScale(school?.gradingScale);

    const headers = [
      "Student ID / Reg No",
      "Full Name",
      ...exams.flatMap((e) => [`${e.title} (${e.kind} Raw)`, `${e.title} (${e.weightMarks}%)`]),
      ...manualAssessments.flatMap((a) => [`${a.title} (CA Raw)`, `${a.title} (${a.weightMarks}%)`]),
      "Term Total (100%)",
      "Grade",
      "Remark",
    ];

    const rows = enrollments.map((en) => {
      const st = en.student;
      let termTotal = 0;
      const cols: (string | number)[] = [st.username, `"${st.fullName.replace(/"/g, '""')}"`];

      for (const ex of exams) {
        const studentAttempts = attempts.filter((a) => a.examId === ex.id && a.studentId === st.id);
        const bestAttempt = studentAttempts.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
        if (bestAttempt && bestAttempt.score != null) {
          const raw = calculateFinalScore(bestAttempt.score, bestAttempt.adjustments, ex.totalMarks);
          const max = ex.totalMarks || 1;
          const weighted = Math.round(((raw / max) * ex.weightMarks) * 10) / 10;
          cols.push(`${raw}/${ex.totalMarks}`, weighted);
          termTotal += weighted;
        } else {
          cols.push(`0/${ex.totalMarks}`, 0);
        }
      }

      for (const assessment of manualAssessments) {
        const score = assessment.scores.find((entry) => entry.studentId === st.id)?.score ?? 0;
        const weighted = Math.round(((score / assessment.maxMarks) * assessment.weightMarks) * 10) / 10;
        cols.push(`${score}/${assessment.maxMarks}`, weighted);
        termTotal += weighted;
      }

      termTotal = Math.round(termTotal * 10) / 10;
      const { grade, remark } = gradeFor(termTotal, scale);
      cols.push(termTotal, grade, remark);
      return cols.join(",");
    });

    const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\n");
    const safeTitle = `${klass.name}-${subject.name}-${term.name}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="scoresheet-${safeTitle}.csv"`);
    res.send(csvContent);
  })
);

export const examsRouter = Router();
examsRouter.use(staff);

const detailInclude = {
  subject: { select: { id: true, name: true } },
  term: { select: { id: true, name: true } },
  classes: { include: { class: { select: { id: true, name: true } } } },
  questions: {
    orderBy: { position: "asc" as const },
    include: {
      question: {
        select: {
          id: true,
          type: true,
          text: true,
          marks: true,
          archived: true,
          options: { orderBy: { position: "asc" as const } },
        },
      },
    },
  },
  _count: { select: { attempts: true } },
};

async function loadExam(req: Request, id: string) {
  const exam = await prisma.exam.findUnique({ where: { id } });
  if (!exam) return null;
  if (req.user!.role !== "ADMIN" && exam.createdById !== req.user!.id) return null;
  return exam;
}

function notFound(res: Response) {
  return res.status(404).json({ error: "Exam not found" });
}
function draftOnly(res: Response) {
  return res.status(409).json({ error: "Only draft exams can be changed. Unpublish it first." });
}

examsRouter.get(
  "/",
  wrap(async (req, res) => {
    const list = await prisma.exam.findMany({
      where: req.user!.role === "ADMIN" ? {} : { createdById: req.user!.id },
      orderBy: [{ startAt: "desc" }],
      include: {
        subject: { select: { name: true } },
        term: { select: { name: true } },
        classes: { include: { class: { select: { name: true } } } },
        _count: { select: { questions: true, attempts: true } },
      },
    });
    res.json(list);
  })
);

// Live overlap check helper for exam builder
examsRouter.post(
  "/check-overlap",
  wrap(async (req, res) => {
    const { id, kind, startAt, endAt, classIds } = req.body;
    if (!kind || !startAt || !endAt || !Array.isArray(classIds) || classIds.length === 0) {
      return res.json({ overlap: false });
    }
    const otherKind = kind === "CA" ? "EXAM" : "CA";
    const publishedOtherKind = await prisma.exam.findMany({
      where: {
        id: id ? { not: id } : undefined,
        status: "PUBLISHED",
        kind: otherKind,
        classes: { some: { classId: { in: classIds } } },
      },
      include: { classes: { include: { class: { select: { name: true } } } } },
    });
    const result = checkAssessmentOverlap({ id, kind, startAt, endAt, classIds }, publishedOtherKind);
    res.json(result);
  })
);

examsRouter.get(
  "/:id",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    res.json(await prisma.exam.findUnique({ where: { id: exam.id }, include: detailInclude }));
  })
);

examsRouter.post(
  "/",
  wrap(async (req, res) => {
    const { classIds, ...data } = parse(examCreateSchema, req.body);
    if (!(await canUseSubject(req.user!, data.subjectId)))
      return res.status(403).json({ error: "You are not assigned to that subject" });
    if ((await forbiddenClasses(req.user!, data.subjectId, classIds)).length)
      return res.status(403).json({ error: "You are not assigned to teach this subject in one of the selected classes" });

    const exam = await prisma.exam.create({
      data: {
        ...data,
        instructions: data.instructions || null,
        startAt: new Date(data.startAt),
        endAt: new Date(data.endAt),
        createdById: req.user!.id,
        classes: { create: classIds.map((classId) => ({ classId })) },
      },
    });
    await audit(req, "EXAM_CREATED", "Exam", exam.id, { title: exam.title, kind: exam.kind });
    res.status(201).json(exam);
  })
);

examsRouter.patch(
  "/:id",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    if (exam.status !== "DRAFT") return draftOnly(res);
    const { classIds, startAt, endAt, ...rest } = parse(examUpdateSchema, req.body);
    const start = startAt ? new Date(startAt) : exam.startAt;
    const end = endAt ? new Date(endAt) : exam.endAt;
    if (end <= start) return res.status(400).json({ error: "End time must be after start time" });
    if (classIds && (await forbiddenClasses(req.user!, exam.subjectId, classIds)).length)
      return res.status(403).json({ error: "You are not assigned to teach this subject in one of the selected classes" });

    const updated = await prisma.$transaction(async (tx) => {
      if (classIds) {
        await tx.examAssignment.deleteMany({ where: { examId: exam.id } });
        await tx.examAssignment.createMany({ data: classIds.map((classId) => ({ examId: exam.id, classId })) });
      }
      return tx.exam.update({
        where: { id: exam.id },
        data: {
          ...rest,
          instructions: rest.instructions === undefined ? undefined : rest.instructions || null,
          startAt: start,
          endAt: end,
        },
      });
    });
    await audit(req, "EXAM_UPDATED", "Exam", exam.id);
    res.json(updated);
  })
);

examsRouter.delete(
  "/:id",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    const attempts = await prisma.attempt.count({ where: { examId: exam.id } });
    if (attempts > 0) return res.status(409).json({ error: "This exam has student attempts and cannot be deleted. Close it to stop further starts; attempt records are kept for results and audit." });
    await prisma.exam.delete({ where: { id: exam.id } });
    await audit(req, "EXAM_DELETED", "Exam", exam.id, { title: exam.title });
    res.json({ ok: true });
  })
);

examsRouter.put(
  "/:id/questions",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    if (exam.status !== "DRAFT") return draftOnly(res);
    const { items } = parse(examQuestionsSchema, req.body);
    const ids = items.map((i) => i.questionId);
    if (new Set(ids).size !== ids.length) return res.status(400).json({ error: "A question was selected twice" });

    const found = await prisma.question.findMany({
      where: { id: { in: ids }, archived: false },
      include: { bank: true },
    });
    if (found.length !== ids.length) return res.status(400).json({ error: "One or more questions were not found or archived" });
    for (const q of found) {
      if (q.bank.subjectId !== exam.subjectId) return res.status(400).json({ error: "Questions must belong to this exam's subject" });
      if (req.user!.role !== "ADMIN" && q.bank.ownerId !== req.user!.id)
        return res.status(403).json({ error: "You can only use questions from your own banks" });
    }

    const marksById = new Map(found.map((q) => [q.id, q.marks]));
    await prisma.$transaction([
      prisma.examQuestion.deleteMany({ where: { examId: exam.id } }),
      prisma.examQuestion.createMany({
        data: items.map((it, position) => ({
          examId: exam.id,
          questionId: it.questionId,
          position,
          marks: it.marks ?? marksById.get(it.questionId) ?? 1,
        })),
      }),
    ]);
    res.json({ ok: true, count: items.length });
  })
);

examsRouter.post(
  "/:id/questions/random",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    if (exam.status !== "DRAFT") return draftOnly(res);
    const { bankId, count } = parse(randomPickSchema, req.body);
    const bank = await prisma.questionBank.findUnique({ where: { id: bankId } });
    if (!bank || bank.archived || bank.subjectId !== exam.subjectId || (req.user!.role !== "ADMIN" && bank.ownerId !== req.user!.id))
      return res.status(400).json({ error: "Choose one of your question banks for this subject" });
    const existing = await prisma.examQuestion.findMany({ where: { examId: exam.id }, select: { questionId: true, position: true } });
    const taken = new Set(existing.map((e) => e.questionId));
    const pool = (await prisma.question.findMany({ where: { bankId, archived: false } })).filter((q) => !taken.has(q.id));
    if (pool.length < count)
      return res.status(400).json({ error: `Only ${pool.length} unused question(s) are available in that bank` });
    const picked = randomShuffle(pool).slice(0, count);
    const start = existing.reduce((m, e) => Math.max(m, e.position + 1), 0);
    await prisma.examQuestion.createMany({
      data: picked.map((q, i) => ({ examId: exam.id, questionId: q.id, position: start + i, marks: q.marks })),
    });
    res.json({ ok: true, added: picked.length });
  })
);

// ---- Publishing ----
examsRouter.post(
  "/:id/publish",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    if (exam.status !== "DRAFT") return res.status(409).json({ error: "This exam is not a draft" });

    const full = await prisma.exam.findUniqueOrThrow({
      where: { id: exam.id },
      include: {
        classes: true,
        questions: { orderBy: { position: "asc" }, include: { question: { include: { options: { orderBy: { position: "asc" } } } } } },
      },
    });

    const problems: string[] = [];
    if (full.classes.length === 0) problems.push("Assign the exam to at least one class.");
    if (full.questions.length === 0) problems.push("Add at least one question.");
    const objectivePoolCount = full.questions.filter((eq) => eq.question.type !== "ESSAY").length;
    if (full.objectiveDrawCount != null && objectivePoolCount < full.objectiveDrawCount)
      problems.push(`Objective draw count (${full.objectiveDrawCount}) exceeds the ${objectivePoolCount} available objective questions.`);
    if (full.endAt <= new Date()) problems.push("The end time is in the past.");
    if (full.endAt <= full.startAt) problems.push("The end time must be after the start time.");
    if (full.durationMinutes > (full.endAt.getTime() - full.startAt.getTime()) / 60000)
      problems.push("The duration is longer than the time between start and end.");
    if ((await forbiddenClasses(req.user!, full.subjectId, full.classes.map((c) => c.classId))).length)
      problems.push("You are not assigned to teach this subject in every selected class.");

    // Validation for MCQ vs ESSAY
    for (const [i, eq] of full.questions.entries()) {
      const q = eq.question;
      if (q.archived) problems.push(`Question ${i + 1} has been removed from its bank.`);
      if (q.type === "MCQ") {
        if (q.options.length < 2 || q.options.filter((o) => o.isCorrect).length !== 1) {
          problems.push(`Question ${i + 1} (Multiple Choice) needs at least 2 options and exactly one correct answer.`);
        }
      } else if (q.type === "ESSAY") {
        if (!q.text || q.text.trim().length < 3) {
          problems.push(`Question ${i + 1} (Essay) needs text.`);
        }
        if (eq.marks <= 0) {
          problems.push(`Question ${i + 1} (Essay) needs positive marks.`);
        }
      }
    }

    // Server-enforced scheduling rule: CA and EXAM cannot overlap for any class
    const classIds = full.classes.map((c) => c.classId);
    const otherKind = full.kind === "CA" ? "EXAM" : "CA";
    const publishedOtherKind = await prisma.exam.findMany({
      where: {
        id: { not: exam.id },
        status: "PUBLISHED",
        kind: otherKind,
        classes: { some: { classId: { in: classIds } } },
      },
      include: { classes: { include: { class: { select: { name: true } } } } },
    });

    const overlapResult = checkAssessmentOverlap(
      { id: full.id, kind: full.kind, startAt: full.startAt, endAt: full.endAt, classIds },
      publishedOtherKind
    );
    if (overlapResult.overlap && overlapResult.conflict) {
      const c = overlapResult.conflict;
      const startFmt = new Date(c.startAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" });
      const endFmt = new Date(c.endAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" });
      problems.push(
        `Scheduling conflict: Conflicting ${c.kind} "${c.title}" is already scheduled from ${startFmt} to ${endFmt} for one of the selected classes.`
      );
    }

    if (problems.length) return res.status(400).json({ error: problems.join(" "), problems });

    const totalMarks = full.questions.reduce((sum, q) => sum + q.marks, 0);
    await prisma.$transaction([
      ...full.questions.map((eq) =>
        prisma.examQuestion.update({
          where: { id: eq.id },
          data: {
            snapshot: {
              type: eq.question.type,
              text: eq.question.text,
              marks: eq.marks,
              topic: eq.question.topic,
              imagePath: eq.question.imagePath,
              options:
                eq.question.type === "ESSAY"
                  ? []
                  : eq.question.options.map((o) => ({
                      id: o.id,
                      text: o.text,
                      isCorrect: o.isCorrect,
                      position: o.position,
                    })),
            },
          },
        })
      ),
      prisma.exam.update({ where: { id: exam.id }, data: { status: "PUBLISHED", totalMarks, publishedAt: new Date() } }),
    ]);
    await audit(req, "EXAM_PUBLISHED", "Exam", exam.id, { title: exam.title, totalMarks, questions: full.questions.length, kind: full.kind });
    res.json({ ok: true, totalMarks });
  })
);

examsRouter.post(
  "/:id/unpublish",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    if (exam.status !== "PUBLISHED") return res.status(409).json({ error: "This exam is not published" });
    if ((await prisma.attempt.count({ where: { examId: exam.id } })) > 0)
      return res.status(409).json({ error: "Students have already started this exam, so it cannot be unpublished." });
    await prisma.exam.update({ where: { id: exam.id }, data: { status: "DRAFT", publishedAt: null } });
    await audit(req, "EXAM_UNPUBLISHED", "Exam", exam.id);
    res.json({ ok: true });
  })
);

examsRouter.post(
  "/:id/close",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    if (exam.status !== "PUBLISHED") return res.status(409).json({ error: "This exam is not published" });
    await prisma.exam.update({ where: { id: exam.id }, data: { status: "CLOSED" } });
    const activeAttempts = await prisma.attempt.findMany({
      where: { examId: exam.id, status: "IN_PROGRESS" },
      select: { id: true },
    });
    for (const attempt of activeAttempts) await finalizeAttempt(attempt.id, "SUBMITTED");
    await audit(req, "EXAM_CLOSED", "Exam", exam.id);
    res.json({ ok: true });
  })
);

// ---------------- Essay Marking Endpoints ----------------

examsRouter.get(
  "/:id/essays/search",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    const q = ((req.query.q as string) || "").trim();
    const normalized = normalizePaperCode(q);

    const essayEqs = await prisma.examQuestion.findMany({
      where: { examId: exam.id, question: { type: "ESSAY" } },
      select: { id: true, marks: true },
    });
    const totalEssayMarks = essayEqs.reduce((sum, e) => sum + e.marks, 0);

    const attempts = await prisma.attempt.findMany({
      where: {
        examId: exam.id,
        status: { in: ["SUBMITTED", "EXPIRED"] },
        ...(q
          ? {
              OR: [
                { paperCode: { contains: normalized, mode: "insensitive" } },
                { student: { fullName: { contains: q, mode: "insensitive" } } },
                { student: { username: { contains: q, mode: "insensitive" } } },
              ],
            }
          : {}),
      },
      include: {
        student: { select: { fullName: true, username: true } },
        essayScores: true,
      },
      take: 20,
      orderBy: [{ startedAt: "desc" }],
    });

    const results = attempts.map((a) => {
      const markedCount = a.essayScores.length;
      const isComplete = markedCount >= essayEqs.length;
      const essayScoreEarned = a.essayScores.reduce((sum, s) => sum + s.score, 0);
      return {
        attemptId: a.id,
        studentName: a.student.fullName,
        username: a.student.username,
        paperCode: a.paperCode,
        objectiveScore: a.objectiveScore ?? a.score,
        totalMarks: a.totalMarks,
        essayMarksTotal: totalEssayMarks,
        essayScoreEarned,
        essayCount: essayEqs.length,
        markedCount,
        status: isComplete ? "MARKED" : "PENDING",
      };
    });

    res.json({ results, totalEssayMarks, essayCount: essayEqs.length });
  })
);

examsRouter.get(
  "/:id/essays/pending",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    const essayEqs = await prisma.examQuestion.findMany({
      where: { examId: exam.id, question: { type: "ESSAY" } },
    });
    if (essayEqs.length === 0) return res.json({ pendingCount: 0, pending: [] });

    const attempts = await prisma.attempt.findMany({
      where: { examId: exam.id, status: { in: ["SUBMITTED", "EXPIRED"] } },
      include: {
        student: { select: { fullName: true, username: true } },
        essayScores: true,
      },
      orderBy: [{ startedAt: "asc" }],
    });

    const pending = attempts
      .filter((a) => a.essayScores.length < essayEqs.length)
      .map((a) => ({
        attemptId: a.id,
        studentName: a.student.fullName,
        username: a.student.username,
        paperCode: a.paperCode,
        markedCount: a.essayScores.length,
        totalEssays: essayEqs.length,
      }));

    res.json({ pendingCount: pending.length, pending });
  })
);

examsRouter.get(
  "/:id/attempts/:attemptId/essays",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    const attempt = await prisma.attempt.findFirst({
      where: { id: req.params.attemptId, examId: exam.id },
      include: {
        student: { select: { fullName: true, username: true } },
        essayScores: { include: { markedBy: { select: { fullName: true } } } },
      },
    });
    if (!attempt) return res.status(404).json({ error: "Attempt not found" });

    const essayQuestions = await prisma.examQuestion.findMany({
      where: { examId: exam.id, question: { type: "ESSAY" } },
      orderBy: { position: "asc" },
      include: { question: { select: { text: true, imagePath: true } } },
    });

    const scoresByEq = new Map(attempt.essayScores.map((s) => [s.examQuestionId, s]));

    res.json({
      attempt: {
        id: attempt.id,
        studentName: attempt.student.fullName,
        username: attempt.student.username,
        paperCode: attempt.paperCode,
        objectiveScore: attempt.objectiveScore ?? attempt.score,
        totalMarks: attempt.totalMarks,
      },
      questions: essayQuestions.map((eq, idx) => {
        const scoreRow = scoresByEq.get(eq.id);
        const snap = eq.snapshot as any;
        return {
          examQuestionId: eq.id,
          index: idx + 1,
          text: snap?.text || eq.question.text,
          marks: eq.marks,
          score: scoreRow?.score ?? null,
          comment: scoreRow?.comment ?? "",
          markedBy: scoreRow?.markedBy?.fullName ?? null,
          markedAt: scoreRow?.markedAt ?? null,
        };
      }),
    });
  })
);

examsRouter.post(
  "/:id/attempts/:attemptId/essays/:examQuestionId",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    const { score, comment } = parse(saveEssayScoreSchema, req.body);

    const [attempt, eq] = await Promise.all([
      prisma.attempt.findFirst({
        where: { id: req.params.attemptId, examId: exam.id },
        include: { student: true, adjustments: true },
      }),
      prisma.examQuestion.findFirst({
        where: { id: req.params.examQuestionId, examId: exam.id },
      }),
    ]);
    if (!attempt || !eq) return res.status(404).json({ error: "Attempt or question not found" });
    if (attempt.status === "IN_PROGRESS") {
      return res.status(400).json({ error: "Cannot mark an exam attempt that is still in progress." });
    }

    if (score > eq.marks) {
      return res.status(400).json({ error: `Score (${score}) exceeds maximum marks for this essay question (${eq.marks}).` });
    }
    if (Math.round(score * 100) !== score * 100) {
      return res.status(400).json({ error: "Score can have at most two decimal places." });
    }

    const previous = await prisma.essayScore.findUnique({
      where: { attemptId_examQuestionId: { attemptId: attempt.id, examQuestionId: eq.id } },
    });

    const saved = await prisma.essayScore.upsert({
      where: { attemptId_examQuestionId: { attemptId: attempt.id, examQuestionId: eq.id } },
      update: { score, comment, markedById: req.user!.id, markedAt: new Date() },
      create: { attemptId: attempt.id, examQuestionId: eq.id, score, comment, markedById: req.user!.id },
    });

    const allEssayScores = await prisma.essayScore.findMany({ where: { attemptId: attempt.id } });
    const totalEssayScore = allEssayScores.reduce((sum, s) => sum + s.score, 0);
    const objectiveScore = attempt.objectiveScore ?? (attempt.score || 0);
    const adjustmentsSum = attempt.adjustments.reduce((sum, a) => sum + a.delta, 0);
    const newTotalScore = Math.min(
      attempt.totalMarks || 1000,
      Math.max(0, Math.round((objectiveScore + totalEssayScore + adjustmentsSum) * 100) / 100)
    );

    await prisma.attempt.update({
      where: { id: attempt.id },
      data: { essayScore: totalEssayScore, score: newTotalScore },
    });

    await audit(req, "ESSAY_SCORED", "EssayScore", saved.id, {
      attemptId: attempt.id,
      student: attempt.student.username,
      examQuestionId: eq.id,
      oldScore: previous?.score ?? null,
      newScore: score,
      comment,
    });

    res.json({ ok: true, essayScore: totalEssayScore, totalScore: newTotalScore });
  })
);

// ---------------- Results and Reports ----------------

examsRouter.get(
  "/:id/results",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);

    const fullExam = await prisma.exam.findUniqueOrThrow({
      where: { id: exam.id },
      include: {
        subject: { select: { name: true } },
        term: { select: { name: true } },
        classes: { include: { class: { select: { name: true } } } },
        questions: {
          orderBy: { position: "asc" },
          include: { question: { select: { text: true, options: true, type: true } } },
        },
      },
    });

    const schoolSettings = await prisma.schoolSettings.findUnique({ where: { id: 1 } });
    const passMark = schoolSettings?.passMark ?? 40;
    const gradingScale = normalizeGradingScale(schoolSettings?.gradingScale);

    const attempts = await prisma.attempt.findMany({
      where: { examId: exam.id, status: { not: "VOIDED" } },
      include: {
        student: {
          select: {
            id: true,
            fullName: true,
            username: true,
            enrollments: {
              include: { class: { select: { name: true } } },
              take: 1,
            },
          },
        },
        answers: true,
        adjustments: {
          include: { adjustedBy: { select: { fullName: true } } },
          orderBy: { createdAt: "desc" },
        },
        essayScores: true,
      },
      orderBy: [{ student: { fullName: "asc" } }, { attemptNumber: "desc" }],
    });

    const finishedAttempts = attempts.filter((a) => a.status === "SUBMITTED" || a.status === "EXPIRED");
    const essayQuestionCount = fullExam.questions.filter((eq) => ((eq.snapshot as any)?.type || eq.question.type) === "ESSAY").length;
    const summaryScores = finishedAttempts.map((a) => ({
      score: calculateFinalScore(a.score, a.adjustments, a.totalMarks ?? exam.totalMarks),
      totalMarks: a.totalMarks ?? exam.totalMarks,
    }));
    const summary = calculateExamSummary(summaryScores, passMark);

    const questionStats = calculateQuestionStats(
      fullExam.questions.map((eq) => {
        const snap = eq.snapshot as any;
        return {
          id: eq.id,
          type: snap?.type || eq.question.type,
          text: snap?.text || eq.question.text,
          marks: eq.marks,
          options: snap?.options || eq.question.options || [],
        };
      }),
      finishedAttempts
    );

    const students = attempts.map((a) => {
      const attemptTotalMarks = a.totalMarks ?? exam.totalMarks;
      const finalScore = calculateFinalScore(a.score, a.adjustments, attemptTotalMarks);
      const percentage = attemptTotalMarks > 0 ? Math.round((finalScore / attemptTotalMarks) * 100) : 0;
      const { grade, remark } = gradeFor(percentage, gradingScale);
      const passed = percentage >= passMark;
      const className = a.student.enrollments[0]?.class?.name || "Unassigned";

      return {
        attemptId: a.id,
        attemptNumber: a.attemptNumber,
        studentId: a.student.id,
        fullName: a.student.fullName,
        username: a.student.username,
        className,
        paperCode: a.paperCode,
        status: a.status,
        startedAt: a.startedAt,
        submittedAt: a.submittedAt,
        tabLeaveCount: a.tabLeaveCount,
        ipAddress: a.ipAddress,
        baseScore: a.score,
        objectiveScore: a.objectiveScore,
        essayScore: a.essayScore,
        essayPending: a.essayScores.length < essayQuestionCount,
        provisional: a.essayScores.length < essayQuestionCount,
        finalScore,
        totalMarks: attemptTotalMarks,
        percentage,
        grade,
        remark,
        passed,
        correctCount: a.correctCount ?? 0,
        wrongCount: a.wrongCount ?? 0,
        unansweredCount: a.unansweredCount ?? 0,
        resultReleased: a.resultReleased,
        retakeGranted: a.retakeGranted,
        retakeReason: a.retakeReason,
        adjustments: a.adjustments.map((adj) => ({
          id: adj.id,
          delta: adj.delta,
          reason: adj.reason,
          adjustedBy: adj.adjustedBy.fullName,
          createdAt: adj.createdAt,
        })),
      };
    });

    res.json({
      exam: {
        id: fullExam.id,
        title: fullExam.title,
        kind: fullExam.kind,
        weightMarks: fullExam.weightMarks,
        calculator: fullExam.calculator,
        status: fullExam.status,
        subject: fullExam.subject.name,
        term: fullExam.term?.name || null,
        classes: fullExam.classes.map((c) => c.class.name),
        totalMarks: fullExam.totalMarks,
        resultRelease: fullExam.resultRelease,
        durationMinutes: fullExam.durationMinutes,
      },
      schoolSettings: {
        name: schoolSettings?.name || "Your School",
        motto: schoolSettings?.motto || null,
        address: schoolSettings?.address || null,
        hasLogo: Boolean(schoolSettings?.logoData),
        logoVersion: schoolSettings?.logoVersion || 0,
        passMark,
        gradingScale,
      },
      summary,
      questionStats,
      students,
    });
  })
);

examsRouter.get(
  "/:id/results/csv",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);

    const [fullExam, schoolSettings] = await Promise.all([
      prisma.exam.findUniqueOrThrow({
        where: { id: exam.id },
        include: {
          subject: { select: { name: true } },
          classes: { include: { class: { select: { name: true } } } },
        },
      }),
      prisma.schoolSettings.findUnique({ where: { id: 1 } }),
    ]);

    const passMark = schoolSettings?.passMark ?? 40;
    const gradingScale = normalizeGradingScale(schoolSettings?.gradingScale);

    const attempts = await prisma.attempt.findMany({
      where: { examId: exam.id, status: { not: "VOIDED" } },
      include: {
        student: {
          select: {
            fullName: true,
            username: true,
            enrollments: { include: { class: { select: { name: true } } }, take: 1 },
          },
        },
        adjustments: true,
      },
      orderBy: [{ student: { fullName: "asc" } }, { attemptNumber: "desc" }],
    });

    const headers = [
      "Student ID / Reg No",
      "Full Name",
      "Class",
      "Status",
      "Attempt",
      "Type",
      "Paper Code",
      "Objective Score",
      "Essay Score",
      "Final Score",
      "Total Marks",
      "Percentage",
      "Grade",
      "Remark",
      "Passed",
      "Result Released",
    ];

    const rows = attempts.map((a) => {
      const attemptTotalMarks = a.totalMarks ?? exam.totalMarks;
      const finalScore = calculateFinalScore(a.score, a.adjustments, attemptTotalMarks);
      const percentage = attemptTotalMarks > 0 ? Math.round((finalScore / attemptTotalMarks) * 100) : 0;
      const { grade, remark } = gradeFor(percentage, gradingScale);
      const passed = percentage >= passMark ? "YES" : "NO";
      const className = a.student.enrollments[0]?.class?.name || "Unassigned";

      return [
        a.student.username,
        `"${a.student.fullName.replace(/"/g, '""')}"`,
        `"${className.replace(/"/g, '""')}"`,
        a.status,
        a.attemptNumber,
        fullExam.kind,
        a.paperCode || "-",
        a.objectiveScore ?? "-",
        a.essayScore ?? "-",
        finalScore,
        attemptTotalMarks,
        `${percentage}%`,
        grade,
        `"${remark.replace(/"/g, '""')}"`,
        passed,
        a.resultReleased ? "YES" : "NO",
      ].join(",");
    });

    const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\n");
    const safeTitle = fullExam.title.replace(/[^a-zA-Z0-9_-]/g, "_");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="results-${safeTitle}.csv"`);
    res.send(csvContent);
  })
);

examsRouter.post(
  "/:id/release-results",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    const { release } = parse(releaseResultsSchema, req.body);

    const essayEqs = await prisma.examQuestion.findMany({
      where: { examId: exam.id, question: { type: "ESSAY" } },
    });

    const attempts = await prisma.attempt.findMany({
      where: { examId: exam.id, status: { not: "VOIDED" } },
      include: { student: true, essayScores: true },
    });

    const skipped: { student: string; reason: string }[] = [];
    if (release && essayEqs.length > 0) {
      const eligibleIds: string[] = [];
      for (const a of attempts) {
        if (a.essayScores.length < essayEqs.length) {
          skipped.push({ student: a.student.username, reason: "Pending essay marking" });
        } else {
          eligibleIds.push(a.id);
        }
      }
      await prisma.attempt.updateMany({
        where: { id: { in: eligibleIds } },
        data: { resultReleased: true },
      });
      await audit(req, "RESULTS_RELEASED", "Exam", exam.id, {
        examTitle: exam.title,
        releasedCount: eligibleIds.length,
        skippedCount: skipped.length,
      });
      return res.json({ ok: true, count: eligibleIds.length, released: true, skipped });
    }

    const result = await prisma.attempt.updateMany({
      where: { examId: exam.id, status: { not: "VOIDED" } },
      data: { resultReleased: release },
    });

    await audit(req, release ? "RESULTS_RELEASED" : "RESULTS_WITHDRAWN", "Exam", exam.id, {
      examTitle: exam.title,
      attemptsAffected: result.count,
      release,
    });

    res.json({ ok: true, count: result.count, released: release, skipped: [] });
  })
);

examsRouter.post(
  "/:id/attempts/:attemptId/release",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    const { release } = parse(releaseResultsSchema, req.body);

    const attempt = await prisma.attempt.findFirst({
      where: { id: req.params.attemptId, examId: exam.id },
      include: { student: true, essayScores: true },
    });
    if (!attempt) return res.status(404).json({ error: "Attempt not found" });
    if (attempt.status === "VOIDED") return res.status(409).json({ error: "This attempt is voided and cannot have its result released." });

    if (release) {
      const essayCount = await prisma.examQuestion.count({
        where: { examId: exam.id, question: { type: "ESSAY" } },
      });
      if (attempt.essayScores.length < essayCount) {
        return res.status(400).json({ error: "Cannot release result: this student has pending essay marks that have not been scored yet." });
      }
    }

    const updated = await prisma.attempt.update({
      where: { id: attempt.id },
      data: { resultReleased: release },
    });

    await audit(req, release ? "STUDENT_RESULT_RELEASED" : "STUDENT_RESULT_WITHDRAWN", "Attempt", attempt.id, {
      student: attempt.student.username,
      examTitle: exam.title,
      released: release,
    });

    res.json({ ok: true, resultReleased: updated.resultReleased });
  })
);

examsRouter.post(
  "/:id/attempts/:attemptId/adjust",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    const { delta, reason } = parse(scoreAdjustmentSchema, req.body);

    const attempt = await prisma.attempt.findFirst({
      where: { id: req.params.attemptId, examId: exam.id },
      include: { student: true, adjustments: true },
    });
    if (!attempt) return res.status(404).json({ error: "Attempt not found" });
    if (attempt.status === "IN_PROGRESS") {
      return res.status(400).json({ error: "Cannot adjust score of an in-progress attempt" });
    }

    const adjustment = await prisma.scoreAdjustment.create({
      data: {
        attemptId: attempt.id,
        adjustedById: req.user!.id,
        delta,
        reason,
      },
      include: { adjustedBy: { select: { fullName: true } } },
    });

    const allAdjustments = [...attempt.adjustments, adjustment];
    const newFinalScore = calculateFinalScore(attempt.score, allAdjustments, exam.totalMarks);

    await audit(req, "SCORE_ADJUSTED", "ScoreAdjustment", adjustment.id, {
      attemptId: attempt.id,
      student: attempt.student.username,
      examTitle: exam.title,
      delta,
      reason,
      previousFinalScore: calculateFinalScore(attempt.score, attempt.adjustments, exam.totalMarks),
      newFinalScore,
    });

    res.json({
      ok: true,
      adjustment: {
        id: adjustment.id,
        delta: adjustment.delta,
        reason: adjustment.reason,
        adjustedBy: adjustment.adjustedBy.fullName,
        createdAt: adjustment.createdAt,
      },
      finalScore: newFinalScore,
    });
  })
);

examsRouter.post(
  "/:id/attempts/:attemptId/void",
  wrap(async (req, res) => {
    const exam = await loadExam(req, req.params.id);
    if (!exam) return notFound(res);
    const { reason } = parse(retakeAttemptSchema, req.body);

    const attempt = await prisma.attempt.findFirst({
      where: { id: req.params.attemptId, examId: exam.id },
      include: { student: true },
    });
    if (!attempt) return res.status(404).json({ error: "Attempt not found" });
    if (attempt.status === "VOIDED") return res.status(409).json({ error: "This attempt is already voided." });

    await prisma.attempt.update({
      where: { id: attempt.id },
      data: {
        status: "VOIDED",
        voidReason: reason,
        voidedAt: new Date(),
        voidedById: req.user!.id,
        retakeGranted: true,
        retakeReason: reason,
        resultReleased: false,
      },
    });

    await audit(req, "ATTEMPT_VOIDED_MAKEUP_GRANTED", "Attempt", attempt.id, {
      student: attempt.student.username,
      examTitle: exam.title,
      attemptNumber: attempt.attemptNumber,
      reason,
    });

    res.json({ ok: true, voided: true, makeupGranted: true, attemptNumber: attempt.attemptNumber + 1 });
  })
);
