import { Router, type Request, type Response } from "express";
import { answerSchema, calculateFinalScore, generatePaperCode } from "@cbt/shared";
import { prisma } from "../lib/db.js";
import { requireRole } from "../lib/auth.js";
import { computeDeadline, isPastDeadline, shuffled } from "../lib/marking.js";
import { currentClassId, finalizeAttempt } from "../lib/attempts.js";
import { nextMakeupAttemptNumber } from "../lib/makeup.js";
import { parse, wrap } from "../lib/http.js";

export const studentRouter = Router();
studentRouter.use(requireRole("STUDENT"));

type OrderEntry = { eq: string; opts: string[] };

/** Load an attempt the signed-in student owns; finalises it first if its deadline has passed. */
async function loadOwnAttempt(req: Request, res: Response) {
  let attempt = await prisma.attempt.findUnique({
    where: { id: req.params.id },
    include: { exam: true, adjustments: true },
  });
  if (!attempt || attempt.studentId !== req.user!.id) {
    res.status(404).json({ error: "Attempt not found" });
    return null;
  }
  if (attempt.status === "IN_PROGRESS" && isPastDeadline(new Date(), attempt.deadlineAt)) {
    await finalizeAttempt(attempt.id, "EXPIRED");
    attempt = await prisma.attempt.findUniqueOrThrow({
      where: { id: attempt.id },
      include: { exam: true, adjustments: true },
    });
  }
  return attempt;
}

function resultFor(attempt: any) {
  const released = attempt.exam.resultRelease === "IMMEDIATE" || attempt.resultReleased;
  if (!released || attempt.score == null) return { released: false, paperCode: attempt.paperCode };
  const finalScore = calculateFinalScore(attempt.score, attempt.adjustments || [], attempt.totalMarks);
  return {
    released: true,
    score: finalScore,
    paperCode: attempt.paperCode,
    baseScore: attempt.score,
    objectiveScore: attempt.objectiveScore ?? attempt.score,
    essayScore: attempt.essayScore ?? 0,
    totalMarks: attempt.totalMarks,
    correct: attempt.correctCount,
    wrong: attempt.wrongCount,
    unanswered: attempt.unansweredCount,
    adjustments: (attempt.adjustments || []).map((adj: any) => ({
      delta: adj.delta,
      reason: adj.reason,
    })),
  };
}

// ---- Exams available to this student ----
studentRouter.get(
  "/exams",
  wrap(async (req, res) => {
    const classId = await currentClassId(req.user!.id);
    const now = new Date();
    if (!classId) return res.json({ serverTime: now.toISOString(), exams: [], notEnrolled: true });

    const exams = await prisma.exam.findMany({
      where: { status: { in: ["PUBLISHED", "CLOSED"] }, classes: { some: { classId } } },
      orderBy: { startAt: "desc" },
      include: {
        subject: { select: { name: true } },
        _count: { select: { questions: true } },
        attempts: { where: { studentId: req.user!.id }, orderBy: { attemptNumber: "desc" } },
      },
    });

    const list = exams
      .filter((e) => e.status === "PUBLISHED" || e.attempts.length > 0)
      .map((e) => {
        const a = e.attempts[0];
        const open = e.status === "PUBLISHED" && now >= e.startAt && now < e.endAt;
        const canStart = open && (!a || (a.status === "IN_PROGRESS" && a.deadlineAt > now) || (a.status !== "IN_PROGRESS" && a.retakeGranted));
        return {
          id: e.id,
          title: e.title,
          kind: e.kind,
          weightMarks: e.weightMarks,
          calculator: e.calculator,
          subject: e.subject.name,
          instructions: e.instructions,
          startAt: e.startAt,
          endAt: e.endAt,
          durationMinutes: e.durationMinutes,
          questionCount: e._count.questions,
          totalMarks: e.totalMarks,
          rules: {
            allowBacktrack: e.allowBacktrack,
            allowUnanswered: e.allowUnanswered,
            allowResume: e.allowResume,
            negativeMarking: e.negativeMarking,
          },
          phase: e.status === "CLOSED" || now >= e.endAt ? "ended" : now < e.startAt ? "upcoming" : "open",
          attempt: a ? { id: a.id, status: a.status, attemptNumber: a.attemptNumber, paperCode: a.paperCode } : null,
          // The server decides; the browser only reflects it.
          canStart,
        };
      });
    res.json({ serverTime: now.toISOString(), exams: list });
  })
);

// ---- Start (or resume) ----
studentRouter.post(
  "/exams/:id/start",
  wrap(async (req, res) => {
    const now = new Date();
    const classId = await currentClassId(req.user!.id);
    const exam = await prisma.exam.findUnique({
      where: { id: req.params.id },
      include: { classes: true, questions: { orderBy: { position: "asc" } } },
    });
    // Same answer for "does not exist" and "not yours" so exams can't be probed.
    if (!exam || exam.status === "DRAFT" || !classId || !exam.classes.some((c) => c.classId === classId))
      return res.status(404).json({ error: "Exam not found" });

    const existing = await prisma.attempt.findFirst({
      where: { examId: exam.id, studentId: req.user!.id },
      orderBy: { attemptNumber: "desc" },
    });
    let attemptNumber = 1;
    if (existing) {
      if (existing.status === "IN_PROGRESS" && !isPastDeadline(now, existing.deadlineAt)) {
        if (!exam.allowResume)
          return res.status(403).json({ error: "You already started this exam and it cannot be resumed. Please ask your teacher." });
        return res.json({ attemptId: existing.id, resumed: true });
      }
      const nextNumber = nextMakeupAttemptNumber(existing);
      if (nextNumber !== null) {
        attemptNumber = nextNumber;
        await prisma.attempt.update({ where: { id: existing.id }, data: { retakeGranted: false } });
      } else {
        return res.status(409).json({ error: "You have already completed this exam." });
      }
    }

    // Defence in depth: a student may have only ONE attempt in progress across all assessments
    const otherActive = await prisma.attempt.findFirst({
      where: {
        studentId: req.user!.id,
        status: "IN_PROGRESS",
        deadlineAt: { gt: now },
        examId: { not: exam.id },
      },
      include: { exam: { select: { title: true, kind: true } } },
    });
    if (otherActive) {
      return res.status(409).json({
        error: `You already have an active assessment in progress ("${otherActive.exam.title}"). You cannot take two assessments at the same time. Please complete or submit it first.`,
      });
    }

    if (exam.status !== "PUBLISHED") return res.status(409).json({ error: "This exam is closed." });
    if (now < exam.startAt) return res.status(409).json({ error: "This exam has not opened yet." });
    if (now >= exam.endAt) return res.status(409).json({ error: "This exam has ended." });

    const objectiveQuestions = exam.questions.filter((eq) => (eq.snapshot as any)?.type !== "ESSAY");
    const essayQuestions = exam.questions.filter((eq) => (eq.snapshot as any)?.type === "ESSAY");
    const orderedQuestions = [
      ...(exam.shuffleQuestions ? shuffled(objectiveQuestions) : objectiveQuestions),
      ...(exam.shuffleQuestions ? shuffled(essayQuestions) : essayQuestions),
    ];
    const order: OrderEntry[] = orderedQuestions.map((eq) => {
      const snap = eq.snapshot as any;
      const opts: { id: string; position: number }[] = snap?.options ?? [];
      const sorted = [...opts].sort((a, b) => a.position - b.position);
      return { eq: eq.id, opts: (exam.shuffleOptions ? shuffled(sorted) : sorted).map((o) => o.id) };
    });

    let attempt;
    for (let retry = 0; retry < 5; retry++) {
      const paperCode = generatePaperCode();
      try {
        attempt = await prisma.attempt.create({
          data: {
            examId: exam.id,
            studentId: req.user!.id,
            paperCode,
            attemptNumber,
            startedAt: now,
            deadlineAt: computeDeadline(now, exam.durationMinutes, exam.endAt),
            questionOrder: order as any,
          },
        });
        break;
      } catch (e: any) {
        if (e?.code === "P2002" && e?.meta?.target?.includes("paperCode")) {
          continue; // retry with a new code
        }
        if (e?.code === "P2002") {
          const again = await prisma.attempt.findFirstOrThrow({
            where: { examId: exam.id, studentId: req.user!.id },
            orderBy: { attemptNumber: "desc" },
          });
          return res.json({ attemptId: again.id, resumed: true });
        }
        throw e;
      }
    }
    if (!attempt) return res.status(500).json({ error: "Could not generate unique paper code. Please try again." });
    res.status(201).json({ attemptId: attempt.id, resumed: false });
  })
);

// ---- Read the attempt (questions never include correct answers) ----
studentRouter.get(
  "/attempts/:id",
  wrap(async (req, res) => {
    const attempt = await loadOwnAttempt(req, res);
    if (!attempt) return;
    const base = {
      serverTime: new Date().toISOString(),
      attempt: {
        id: attempt.id,
        paperCode: attempt.paperCode,
        status: attempt.status,
        startedAt: attempt.startedAt,
        deadlineAt: attempt.deadlineAt,
        submittedAt: attempt.submittedAt,
        furthestIndex: attempt.furthestIndex,
      },
      exam: {
        title: attempt.exam.title,
        kind: attempt.exam.kind,
        calculator: attempt.exam.calculator,
        instructions: attempt.exam.instructions,
        durationMinutes: attempt.exam.durationMinutes,
        allowBacktrack: attempt.exam.allowBacktrack,
        allowUnanswered: attempt.exam.allowUnanswered,
      },
    };
    if (attempt.status !== "IN_PROGRESS") return res.json({ ...base, result: resultFor(attempt) });

    const order = attempt.questionOrder as unknown as OrderEntry[];
    const eqs = await prisma.examQuestion.findMany({ where: { id: { in: order.map((o) => o.eq) } } });
    const byId = new Map<string, any>(eqs.map((e: any) => [e.id, e]));
    const questions = order.map((o) => {
      const eq = byId.get(o.eq)!;
      const snap = eq.snapshot as any;
      const opts = new Map<string, any>((snap.options || []).map((x: any) => [x.id, x]));
      return {
        id: eq.id,
        type: snap.type || "MCQ",
        text: snap.text,
        marks: eq.marks,
        imagePath: snap.imagePath ? `/api/questions/images/${snap.imagePath}` : null,
        // isCorrect is deliberately not sent.
        options: (o.opts || []).map((id) => ({ id, text: opts.get(id)?.text ?? "" })),
      };
    });
    const answers = await prisma.answer.findMany({ where: { attemptId: attempt.id } });
    res.json({
      ...base,
      questions,
      answers: Object.fromEntries(answers.map((a) => [a.examQuestionId, { optionId: a.selectedOptionId, version: a.version }])),
    });
  })
);

// Record one acknowledged forward navigation so refreshes resume at the current item.
studentRouter.post(
  "/attempts/:id/progress",
  wrap(async (req, res) => {
    const attempt = await loadOwnAttempt(req, res);
    if (!attempt) return;
    if (attempt.status !== "IN_PROGRESS") return res.status(409).json({ error: "This exam has been submitted." });
    const index = Number(req.body?.index);
    const order = attempt.questionOrder as unknown as OrderEntry[];
    if (!Number.isInteger(index) || index < 0 || index >= order.length)
      return res.status(400).json({ error: "That question position is invalid." });
    if (!attempt.exam.allowBacktrack && index > attempt.furthestIndex + 1)
      return res.status(403).json({ error: "Questions must be visited in order." });
    const furthestIndex = Math.max(attempt.furthestIndex, index);
    if (furthestIndex !== attempt.furthestIndex) {
      await prisma.attempt.update({ where: { id: attempt.id }, data: { furthestIndex } });
    }
    res.json({ furthestIndex });
  })
);

// ---- Save one answer (idempotent, version-ordered) ----
studentRouter.put(
  "/attempts/:id/answers/:eqId",
  wrap(async (req, res) => {
    const { optionId, version } = parse(answerSchema, req.body);
    const attempt = await loadOwnAttempt(req, res);
    if (!attempt) return;
    if (attempt.status !== "IN_PROGRESS")
      return res.status(409).json({ error: "Time is up. This exam has been submitted.", code: "FINISHED" });

    const order = attempt.questionOrder as unknown as OrderEntry[];
    const qIndex = order.findIndex((o) => o.eq === req.params.eqId);
    if (qIndex === -1) return res.status(400).json({ error: "That question is not part of this attempt" });
    const entry = order[qIndex];
    if (optionId && !entry.opts.includes(optionId)) return res.status(400).json({ error: "Invalid option for this question" });

    // Server-side enforcement of allowBacktrack:
    if (!attempt.exam.allowBacktrack) {
      if (qIndex > attempt.furthestIndex + 1) {
        return res.status(403).json({ error: "Questions must be visited in order." });
      }
      if (qIndex < attempt.furthestIndex) {
        return res.status(403).json({
          error: "Backtracking to earlier questions is not allowed for this exam",
          code: "BACKTRACK_FORBIDDEN",
        });
      }
      if (qIndex > attempt.furthestIndex) {
        await prisma.attempt.update({
          where: { id: attempt.id },
          data: { furthestIndex: qIndex },
        });
        attempt.furthestIndex = qIndex;
      }
    }

    // Apply only if newer than what is stored; repeated or out-of-order requests change nothing.
    const updated = await prisma.answer.updateMany({
      where: { attemptId: attempt.id, examQuestionId: entry.eq, version: { lt: version } },
      data: { selectedOptionId: optionId, version, savedAt: new Date() },
    });
    if (updated.count === 0) {
      try {
        await prisma.answer.create({
          data: { attemptId: attempt.id, examQuestionId: entry.eq, selectedOptionId: optionId, version },
        });
      } catch (e: any) {
        if (e?.code !== "P2002") throw e; // row already exists at >= this version: stale request, ignore
      }
    }
    const stored = await prisma.answer.findUniqueOrThrow({
      where: { attemptId_examQuestionId: { attemptId: attempt.id, examQuestionId: entry.eq } },
    });
    // The explicit acknowledgement the browser waits for before showing "Saved".
    res.json({ saved: true, optionId: stored.selectedOptionId, version: stored.version, serverTime: new Date().toISOString() });
  })
);

// ---- Submit ----
studentRouter.post(
  "/attempts/:id/submit",
  wrap(async (req, res) => {
    const attempt = await loadOwnAttempt(req, res);
    if (!attempt) return;
    if (attempt.status === "IN_PROGRESS") {
      if (!attempt.exam.allowUnanswered) {
        const order = attempt.questionOrder as unknown as OrderEntry[];
        const mcqCount = await prisma.examQuestion.count({
          where: { id: { in: order.map((o) => o.eq) }, question: { type: "MCQ" } },
        });
        const answered = await prisma.answer.count({ where: { attemptId: attempt.id, selectedOptionId: { not: null } } });
        if (answered < mcqCount)
          return res.status(400).json({ error: `Please answer every multiple-choice question before submitting (${mcqCount - answered} unanswered).`, code: "UNANSWERED" });
      }
      await finalizeAttempt(attempt.id, "SUBMITTED");
    }
    // Repeated submits (double-click, retry after a dropped response) simply return the outcome.
    const final = await prisma.attempt.findUniqueOrThrow({ where: { id: attempt.id }, include: { exam: true } });
    res.json({ status: final.status, submittedAt: final.submittedAt, result: resultFor(final) });
  })
);
