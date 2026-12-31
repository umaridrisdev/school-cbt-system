/** Pure marking and timing rules (no database) so they can be unit-tested. */
export {
  gradeFor,
  calculateFinalScore,
  calculateExamSummary,
  calculateQuestionStats,
  DEFAULT_GRADING_SCALE,
  type GradingScaleEntry,
  type ClassExamSummary,
  type QuestionStat,
} from "@cbt/shared";


export type MarkQuestion = {
  id: string;
  type?: "MCQ" | "ESSAY";
  marks: number;
  options: { id: string; isCorrect: boolean }[];
};

export type MarkResult = {
  score: number;
  objectiveScore: number;
  objectiveMarks: number;
  essayMarks: number;
  totalMarks: number;
  correct: number;
  wrong: number;
  unanswered: number;
};

export function markAttempt(
  questions: MarkQuestion[],
  answers: Record<string, string | null | undefined>,
  negative: { enabled: boolean; fraction: number }
): MarkResult {
  let score = 0, correct = 0, wrong = 0, unanswered = 0;
  let objectiveMarks = 0, essayMarks = 0;

  for (const q of questions) {
    if (q.type === "ESSAY") {
      essayMarks += q.marks;
      // Essay questions do not count towards objective answers or MCQ unanswered counts.
      continue;
    }
    objectiveMarks += q.marks;
    const selected = answers[q.id];
    if (!selected) {
      unanswered++;
      continue;
    }
    if (q.options.find((o) => o.id === selected)?.isCorrect) {
      score += q.marks;
      correct++;
    } else {
      wrong++;
      if (negative.enabled) score -= q.marks * negative.fraction;
    }
  }
  // A student's objective total never drops below zero.
  score = Math.max(0, Math.round(score * 100) / 100);
  const totalMarks = objectiveMarks + essayMarks;
  return {
    score, // objective score
    objectiveScore: score,
    objectiveMarks,
    essayMarks,
    totalMarks,
    correct,
    wrong,
    unanswered,
  };
}

/** Allowed lag for in-flight saves/submits that left the browser just before the deadline. */
export const DEADLINE_GRACE_MS = 5000;

export function computeDeadline(start: Date, durationMinutes: number, examEnd: Date): Date {
  return new Date(Math.min(start.getTime() + durationMinutes * 60_000, examEnd.getTime()));
}

export function isPastDeadline(now: Date, deadline: Date, graceMs = DEADLINE_GRACE_MS): boolean {
  return now.getTime() > deadline.getTime() + graceMs;
}

export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
