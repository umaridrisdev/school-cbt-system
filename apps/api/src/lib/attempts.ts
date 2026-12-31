import { prisma } from "./db.js";
import { DEADLINE_GRACE_MS, markAttempt, type MarkQuestion } from "./marking.js";

/**
 * Closes an attempt and marks it, exactly once. The conditional update means that if a
 * submit request and the expiry sweeper race, only one of them wins and the other is a no-op.
 * Returns true when this call performed the finalisation.
 */
export async function finalizeAttempt(attemptId: string, status: "SUBMITTED" | "EXPIRED"): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.attempt.findUnique({ where: { id: attemptId } });
    if (!current) return false;
    const claimed = await tx.attempt.updateMany({
      where: { id: attemptId, status: "IN_PROGRESS" },
      data: { status, submittedAt: status === "EXPIRED" ? current.deadlineAt : new Date() },
    });
    if (claimed.count === 0) return false;

    const attempt = await tx.attempt.findUniqueOrThrow({
      where: { id: attemptId },
      include: { exam: true, answers: true },
    });
    const eqs = await tx.examQuestion.findMany({ where: { examId: attempt.examId } });
    const questions: MarkQuestion[] = eqs.map((eq: any) => ({
      id: eq.id,
      type: (eq.snapshot as any)?.type ?? "MCQ",
      marks: eq.marks,
      options: ((eq.snapshot as any)?.options ?? []).map((o: any) => ({ id: o.id, isCorrect: o.isCorrect })),
    }));
    const answers: Record<string, string | null> = {};
    for (const a of attempt.answers) answers[a.examQuestionId] = a.selectedOptionId;

    const r = markAttempt(questions, answers, {
      enabled: attempt.exam.negativeMarking,
      fraction: attempt.exam.negativeMarkFraction,
    });

    // Check existing essay score if any already marked
    const essayScores = await tx.essayScore.findMany({ where: { attemptId } });
    const totalEssay = essayScores.reduce((sum, s) => sum + s.score, 0);

    await tx.attempt.update({
      where: { id: attemptId },
      data: {
        objectiveScore: r.objectiveScore,
        essayScore: totalEssay,
        score: r.objectiveScore + totalEssay,
        totalMarks: r.totalMarks,
        correctCount: r.correct,
        wrongCount: r.wrong,
        unansweredCount: r.unanswered,
      },
    });
    return true;
  });
}

/** Submits every attempt whose deadline has passed, even if the student never came back. */
export async function sweepExpiredAttempts() {
  const cutoff = new Date(Date.now() - DEADLINE_GRACE_MS);
  const due = await prisma.attempt.findMany({
    where: { status: "IN_PROGRESS", deadlineAt: { lt: cutoff } },
    select: { id: true },
    take: 200,
  });
  for (const a of due) await finalizeAttempt(a.id, "EXPIRED").catch((e) => console.error("sweep failed", a.id, e));
  return due.length;
}

/** Class the student is enrolled in for the current academic session, if any. */
export async function currentClassId(studentId: string): Promise<string | null> {
  const session = await prisma.academicSession.findFirst({ where: { isCurrent: true } });
  if (!session) return null;
  const e = await prisma.enrollment.findUnique({
    where: { studentId_academicSessionId: { studentId, academicSessionId: session.id } },
  });
  return e?.classId ?? null;
}
