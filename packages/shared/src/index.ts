import { z } from "zod";

export const ROLES = ["ADMIN", "TEACHER", "STUDENT"] as const;
export type Role = (typeof ROLES)[number];

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128);

export const gradingScaleSchema = z.array(
  z.object({
    grade: z.string().trim().min(1).max(3),
    min: z.number().min(0).max(100),
    remark: z.string().trim().max(40),
  })
).min(1);

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
  portal: z.enum(["student", "staff"]),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});

export const schoolSettingsSchema = z.object({
  name: z.string().trim().min(2).max(120),
  motto: z.string().trim().max(200).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email().optional().nullable().or(z.literal("")),
  passMark: z.number().int().min(0).max(100),
  gradingScale: gradingScaleSchema,
  studentsMustChoosePassword: z.boolean().default(false),
  teachersCanResetStudentPasswords: z.boolean().default(false),
});

export const academicSessionSchema = z.object({
  name: z.string().trim().min(4).max(20), // e.g. 2026/2027
  isCurrent: z.boolean().optional(),
});

export const termSchema = z.object({
  name: z.string().trim().min(2).max(40), // e.g. First Term
  academicSessionId: z.string().uuid(),
  isCurrent: z.boolean().optional(),
});

export const classSchema = z.object({
  name: z.string().trim().min(1).max(40), // e.g. JSS 1A
  level: z.string().trim().max(40).optional().nullable(),
});

export const subjectSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().max(12).optional().nullable(),
});

export const createUserSchema = z.object({
  username: z.string().trim().min(3).max(64).regex(/^[A-Za-z0-9._/-]+$/, "Letters, numbers and . _ / - only").optional(),
  admissionNumber: z.string().trim().max(64).optional(),
  fullName: z.string().trim().min(2).max(120),
  role: z.enum(ROLES),
  password: passwordSchema.optional(), // generated when omitted
  classId: z.string().uuid().optional(), // students: initial enrolment
});

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  active: z.boolean().optional(),
  role: z.enum(ROLES).optional(),
});

export const enrolSchema = z.object({
  studentId: z.string().uuid(),
  classId: z.string().uuid(),
});

export const teacherAssignmentSchema = z.object({
  teacherId: z.string().uuid(),
  classId: z.string().uuid(),
  subjectId: z.string().uuid(),
});

export const csvImportSchema = z.object({
  csv: z.string().min(1).max(2_000_000),
  classId: z.string().uuid(),
});

export const csvFileSchema = z.object({
  csv: z.string().min(1).max(2_000_000),
});

export const DEFAULT_GRADING_SCALE = [
  { grade: "A", min: 70, remark: "Excellent" },
  { grade: "B", min: 60, remark: "Very Good" },
  { grade: "C", min: 50, remark: "Credit" },
  { grade: "D", min: 45, remark: "Pass" },
  { grade: "E", min: 40, remark: "Fair" },
  { grade: "F", min: 0, remark: "Fail" },
];

/** Return the school's scale when valid, otherwise a usable built-in default. */
export function normalizeGradingScale(scale: unknown): GradingScaleEntry[] {
  const parsed = gradingScaleSchema.safeParse(scale);
  return parsed.success ? parsed.data : DEFAULT_GRADING_SCALE;
}

export type GradingScaleEntry = {
  grade: string;
  min: number;
  remark: string;
};

export function gradeFor(
  percentage: number,
  scale: GradingScaleEntry[] = DEFAULT_GRADING_SCALE
): { grade: string; remark: string } {
  const sorted = [...scale].sort((a, b) => b.min - a.min);
  for (const entry of sorted) {
    if (percentage >= entry.min) {
      return { grade: entry.grade, remark: entry.remark };
    }
  }
  return sorted[sorted.length - 1] ?? { grade: "F", remark: "Fail" };
}

export function calculateFinalScore(
  baseScore: number | null | undefined,
  adjustments: { delta: number }[] = [],
  totalMarks?: number
): number {
  const base = baseScore ?? 0;
  const deltaSum = adjustments.reduce((sum, a) => sum + a.delta, 0);
  let finalScore = Math.round((base + deltaSum) * 100) / 100;
  if (finalScore < 0) finalScore = 0;
  if (totalMarks != null && totalMarks > 0 && finalScore > totalMarks) {
    finalScore = totalMarks;
  }
  return finalScore;
}

export type ClassExamSummary = {
  totalAttempts: number;
  submittedCount: number;
  averageScore: number;
  averagePercentage: number;
  highestScore: number;
  lowestScore: number;
  passRate: number;
  passedCount: number;
  failedCount: number;
};

export function calculateExamSummary(
  scores: { score: number; totalMarks: number }[],
  passMark: number = 40
): ClassExamSummary {
  if (scores.length === 0) {
    return {
      totalAttempts: 0,
      submittedCount: 0,
      averageScore: 0,
      averagePercentage: 0,
      highestScore: 0,
      lowestScore: 0,
      passRate: 0,
      passedCount: 0,
      failedCount: 0,
    };
  }

  let totalScore = 0;
  let totalPct = 0;
  let highest = -Infinity;
  let lowest = Infinity;
  let passedCount = 0;

  for (const s of scores) {
    totalScore += s.score;
    const pct = s.totalMarks > 0 ? Math.round((s.score / s.totalMarks) * 100) : 0;
    totalPct += pct;
    if (s.score > highest) highest = s.score;
    if (s.score < lowest) lowest = s.score;
    if (pct >= passMark) passedCount++;
  }

  const count = scores.length;
  return {
    totalAttempts: count,
    submittedCount: count,
    averageScore: Math.round((totalScore / count) * 10) / 10,
    averagePercentage: Math.round((totalPct / count) * 10) / 10,
    highestScore: highest === -Infinity ? 0 : highest,
    lowestScore: lowest === Infinity ? 0 : lowest,
    passRate: Math.round((passedCount / count) * 100),
    passedCount,
    failedCount: count - passedCount,
  };
}

export type QuestionStat = {
  questionId: string;
  text: string;
  marks: number;
  totalAnswered: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  percentCorrect: number;
  mostChosenWrongOption: { id: string; text: string; count: number } | null;
};

export function calculateQuestionStats(
  questions: {
    id: string;
    type?: QuestionType;
    text: string;
    marks: number;
    options: { id: string; text: string; isCorrect: boolean }[];
  }[],
  attempts: {
    answers: { examQuestionId: string; selectedOptionId: string | null }[];
  }[]
): QuestionStat[] {
  return questions
    .filter((q) => q.type !== "ESSAY")
    .map((q) => {
      let correctCount = 0;
      let wrongCount = 0;
      let unansweredCount = 0;
      const wrongOptionCounts: Record<string, number> = {};

      for (const a of attempts) {
        const ans = a.answers.find((ans) => ans.examQuestionId === q.id);
        const optId = ans?.selectedOptionId;
        if (!optId) {
          unansweredCount++;
          continue;
        }
        const opt = q.options.find((o) => o.id === optId);
        if (opt?.isCorrect) {
          correctCount++;
        } else {
          wrongCount++;
          wrongOptionCounts[optId] = (wrongOptionCounts[optId] || 0) + 1;
        }
      }

      const totalAnswered = correctCount + wrongCount;
      const totalAttempts = attempts.length;
      const percentCorrect = totalAttempts > 0 ? Math.round((correctCount / totalAttempts) * 100) : 0;

      let mostChosenWrongOption: { id: string; text: string; count: number } | null = null;
      let maxWrongCount = 0;
      for (const [optId, count] of Object.entries(wrongOptionCounts)) {
        if (count > maxWrongCount) {
          maxWrongCount = count;
          const opt = q.options.find((o) => o.id === optId);
          mostChosenWrongOption = { id: optId, text: opt?.text ?? optId, count };
        }
      }

      return {
        questionId: q.id,
        text: q.text,
        marks: q.marks,
        totalAnswered,
        correctCount,
        wrongCount,
        unansweredCount,
        percentCorrect,
        mostChosenWrongOption,
      };
    });
}


// ---------------- Phase 2: question banks and exams ----------------

export const DIFFICULTIES = ["EASY", "MEDIUM", "HARD"] as const;

export const bankSchema = z.object({
  name: z.string().trim().min(2).max(80),
  subjectId: z.string().uuid(),
});

export const EXAM_KINDS = ["CA", "EXAM"] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];

export const QUESTION_TYPES = ["MCQ", "ESSAY"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const CALCULATOR_TYPES = ["NONE", "BASIC", "SCIENTIFIC"] as const;
export type CalculatorType = (typeof CALCULATOR_TYPES)[number];

export const questionSchema = z
  .object({
    type: z.enum(QUESTION_TYPES).default("MCQ"),
    text: z.string().trim().min(3, "Question text is too short").max(2000),
    marks: z.number().min(0.01).max(100).default(1),
    topic: z.string().trim().max(80).optional().nullable(),
    difficulty: z.enum(DIFFICULTIES).default("MEDIUM"),
    explanation: z.string().trim().max(1000).optional().nullable(),
    options: z
      .array(z.object({ text: z.string().trim().min(1, "Options cannot be empty").max(500), isCorrect: z.boolean() }))
      .optional()
      .default([]),
  })
  .superRefine((val, ctx) => {
    if (val.type === "MCQ") {
      if (!val.options || val.options.length < 2) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Provide at least 2 options for multiple-choice questions", path: ["options"] });
      } else if (val.options.length > 6) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Maximum 6 options allowed", path: ["options"] });
      } else if (val.options.filter((x) => x.isCorrect).length !== 1) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Mark exactly one option as correct", path: ["options"] });
      }
    }
  });

export const questionCsvSchema = z.object({ csv: z.string().min(1).max(2_000_000) });

export const manualAssessmentSchema = z.object({
  title: z.string().trim().min(2).max(120),
  classId: z.string().uuid(),
  subjectId: z.string().uuid(),
  termId: z.string().uuid(),
  maxMarks: z.number().finite().gt(0).max(1000),
  weightMarks: z.number().int().min(1).max(100),
});

export const manualAssessmentScoresSchema = z.object({
  scores: z.array(z.object({
    studentId: z.string().uuid(),
    score: z.number().finite().min(0).max(1000),
  })).min(1).max(500),
});

const examBase = z.object({
  title: z.string().trim().min(3).max(120),
  kind: z.enum(EXAM_KINDS).default("EXAM"),
  weightMarks: z.number().int().min(1).max(100).default(60),
  calculator: z.enum(CALCULATOR_TYPES).default("NONE"),
  subjectId: z.string().uuid(),
  instructions: z.string().trim().max(2000).optional().nullable(),
  termId: z.string().uuid().optional().nullable(),
  classIds: z.array(z.string().uuid()).max(100).default([]),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  durationMinutes: z.number().int().min(1).max(600),
  shuffleQuestions: z.boolean().default(true),
  shuffleOptions: z.boolean().default(true),
  objectiveDrawCount: z.number().int().min(1).max(300).optional().nullable(),
  allowBacktrack: z.boolean().default(true),
  allowUnanswered: z.boolean().default(true),
  allowResume: z.boolean().default(true),
  resultRelease: z.enum(["IMMEDIATE", "AFTER_APPROVAL"]).default("AFTER_APPROVAL"),
  negativeMarking: z.boolean().default(false),
  negativeMarkFraction: z.number().min(0).max(1).default(0),
});

export const examCreateSchema = examBase.refine((e) => new Date(e.endAt) > new Date(e.startAt), {
  message: "End time must be after start time",
  path: ["endAt"],
});
export const examUpdateSchema = examBase.omit({ subjectId: true }).partial();

export const examQuestionsSchema = z.object({
  items: z
    .array(z.object({ questionId: z.string().uuid(), marks: z.number().min(0.01).max(100).optional() }))
    .max(300),
});

export const randomPickSchema = z.object({
  bankId: z.string().uuid(),
  count: z.number().int().min(1).max(300),
});

// ---------------- Phase 3: student attempts ----------------

export const answerSchema = z.object({
  optionId: z.string().uuid().nullable(),
  version: z.number().int().min(1).max(1_000_000),
});

export const focusEventSchema = z.object({ event: z.enum(["TAB_LEAVE", "FULLSCREEN_EXIT"]) });

// ---------------- Phase 4: results, reports and adjustments ----------------

export const scoreAdjustmentSchema = z.object({
  delta: z.number().min(-1000).max(1000),
  reason: z.string().trim().min(3, "Reason must be at least 3 characters").max(500),
});

export const releaseResultsSchema = z.object({
  release: z.boolean(),
});

export const retakeAttemptSchema = z.object({
  reason: z.string().trim().min(3, "Reason must be at least 3 characters").max(500),
});

export const auditFilterSchema = z.object({
  action: z.string().optional(),
  actorId: z.string().optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

// ---------------- Phase 6: Assessment types, Essays, Calculator, Paper Codes ----------------

export const UNAMBIGUOUS_PAPER_CHARS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function generatePaperCode(length = 5): string {
  let res = "";
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * UNAMBIGUOUS_PAPER_CHARS.length);
    res += UNAMBIGUOUS_PAPER_CHARS[idx];
  }
  return res;
}

export function normalizePaperCode(code: string): string {
  return (code || "").trim().toUpperCase().replace(/[\s-]+/g, "");
}

export const saveEssayScoreSchema = z.object({
  score: z.number().min(0, "Score cannot be negative").max(1000),
  comment: z.string().trim().max(1000).optional().nullable(),
});

export type ExamOverlapCandidate = {
  id?: string;
  kind: ExamKind;
  startAt: string | Date;
  endAt: string | Date;
  classIds: string[];
};

export type ExistingExamForOverlap = {
  id: string;
  title: string;
  kind: ExamKind;
  startAt: string | Date;
  endAt: string | Date;
  classes: { classId: string; class?: { name: string } }[] | string[];
};

/**
 * Server-enforced scheduling rule:
 * For any class, a CA and an EXAM may NOT have overlapping windows [startAt, endAt).
 * Touching boundaries (e.g. A ends at 10:00 and B starts at 10:00) do NOT overlap.
 */
export function checkAssessmentOverlap(
  candidate: ExamOverlapCandidate,
  existingExams: ExistingExamForOverlap[]
): { overlap: boolean; conflict?: { title: string; kind: ExamKind; startAt: string; endAt: string } } {
  const candStart = new Date(candidate.startAt).getTime();
  const candEnd = new Date(candidate.endAt).getTime();
  const candClasses = new Set(candidate.classIds);

  for (const ex of existingExams) {
    if (candidate.id && ex.id === candidate.id) continue;
    // Rule: CA and EXAM cannot overlap for the same class
    const isCaExamPair = (candidate.kind === "CA" && ex.kind === "EXAM") || (candidate.kind === "EXAM" && ex.kind === "CA");
    if (!isCaExamPair) continue;

    const exClassIds = Array.isArray(ex.classes)
      ? ex.classes.map((c) => (typeof c === "string" ? c : c.classId))
      : [];
    const sharesClass = exClassIds.some((cid) => candClasses.has(cid));
    if (!sharesClass) continue;

    const exStart = new Date(ex.startAt).getTime();
    const exEnd = new Date(ex.endAt).getTime();

    // Overlap condition: startA < endB && startB < endA (half-open [start, end))
    if (candStart < exEnd && exStart < candEnd) {
      return {
        overlap: true,
        conflict: {
          title: ex.title,
          kind: ex.kind,
          startAt: new Date(ex.startAt).toISOString(),
          endAt: new Date(ex.endAt).toISOString(),
        },
      };
    }
  }

  return { overlap: false };
}

/**
 * Term weights validator: checks whether assessment weights sum to 100.
 */
export function validateTermWeights(
  assessments: { kind: ExamKind; weightMarks: number }[]
): { valid: boolean; totalWeight: number; warning?: string } {
  const totalWeight = assessments.reduce((sum, a) => sum + (a.weightMarks || 0), 0);
  if (totalWeight !== 100) {
    return {
      valid: false,
      totalWeight,
      warning: `Assessment weights total ${totalWeight}%, but should add up to exactly 100%.`,
    };
  }
  return { valid: true, totalWeight };
}

// ---------------- Calculator Safe Parser ----------------

type CalcToken =
  | { type: "num"; value: number }
  | { type: "op"; value: "+" | "-" | "*" | "/" | "%" | "^" }
  | { type: "fn"; value: "sqrt" | "sin" | "cos" | "tan" | "log" | "ln" }
  | { type: "lparen" }
  | { type: "rparen" };

export function evaluateCalculation(expr: string, isScientific = false): { ok: true; result: number; display: string } | { ok: false; error: string } {
  const clean = expr.trim().toLowerCase().replace(/×/g, "*").replace(/÷/g, "/");
  if (!clean) return { ok: true, result: 0, display: "0" };

  // Tokenize
  const tokens: CalcToken[] = [];
  let i = 0;

  while (i < clean.length) {
    const ch = clean[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d|\./.test(ch)) {
      let numStr = "";
      while (i < clean.length && /[\d.]/.test(clean[i])) {
        numStr += clean[i];
        i++;
      }
      const val = parseFloat(numStr);
      if (isNaN(val)) return { ok: false, error: "Error" };
      tokens.push({ type: "num", value: val });
      continue;
    }

    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "%" || ch === "^") {
      tokens.push({ type: "op", value: ch as any });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }

    if (isScientific) {
      if (clean.startsWith("sqrt", i)) {
        tokens.push({ type: "fn", value: "sqrt" });
        i += 4;
        continue;
      }
      if (clean.startsWith("sin", i)) {
        tokens.push({ type: "fn", value: "sin" });
        i += 3;
        continue;
      }
      if (clean.startsWith("cos", i)) {
        tokens.push({ type: "fn", value: "cos" });
        i += 3;
        continue;
      }
      if (clean.startsWith("tan", i)) {
        tokens.push({ type: "fn", value: "tan" });
        i += 3;
        continue;
      }
      if (clean.startsWith("log", i)) {
        tokens.push({ type: "fn", value: "log" });
        i += 3;
        continue;
      }
      if (clean.startsWith("ln", i)) {
        tokens.push({ type: "fn", value: "ln" });
        i += 2;
        continue;
      }
      if (clean.startsWith("pi", i)) {
        tokens.push({ type: "num", value: Math.PI });
        i += 2;
        continue;
      }
      if (clean.startsWith("e", i)) {
        tokens.push({ type: "num", value: Math.E });
        i += 1;
        continue;
      }
    }

    return { ok: false, error: "Error" };
  }

  // Parser: Shunting Yard algorithm
  const outputQueue: (CalcToken)[] = [];
  const opStack: (CalcToken)[] = [];

  const precedence: Record<string, number> = { "+": 1, "-": 1, "*": 2, "/": 2, "%": 2, "^": 3 };
  const rightAssoc = (op: string) => op === "^";

  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.type === "num") {
      outputQueue.push(t);
    } else if (t.type === "fn") {
      opStack.push(t);
    } else if (t.type === "op") {
      // Unary minus handling
      if (t.value === "-" && (k === 0 || tokens[k - 1].type === "op" || tokens[k - 1].type === "lparen")) {
        outputQueue.push({ type: "num", value: 0 });
      }
      while (
        opStack.length > 0 &&
        opStack[opStack.length - 1].type === "op" &&
        ((!rightAssoc(t.value) && precedence[t.value] <= precedence[(opStack[opStack.length - 1] as any).value]) ||
          (rightAssoc(t.value) && precedence[t.value] < precedence[(opStack[opStack.length - 1] as any).value]))
      ) {
        outputQueue.push(opStack.pop()!);
      }
      opStack.push(t);
    } else if (t.type === "lparen") {
      opStack.push(t);
    } else if (t.type === "rparen") {
      while (opStack.length > 0 && opStack[opStack.length - 1].type !== "lparen") {
        outputQueue.push(opStack.pop()!);
      }
      if (opStack.length === 0) return { ok: false, error: "Error" }; // mismatched paren
      opStack.pop(); // discard lparen
      if (opStack.length > 0 && opStack[opStack.length - 1].type === "fn") {
        outputQueue.push(opStack.pop()!);
      }
    }
  }

  while (opStack.length > 0) {
    const top = opStack.pop()!;
    if (top.type === "lparen" || top.type === "rparen") return { ok: false, error: "Error" };
    outputQueue.push(top);
  }

  // Evaluate RPN
  const evalStack: number[] = [];
  for (const t of outputQueue) {
    if (t.type === "num") {
      evalStack.push(t.value);
    } else if (t.type === "op") {
      if (evalStack.length < 2) return { ok: false, error: "Error" };
      const b = evalStack.pop()!;
      const a = evalStack.pop()!;
      let r = 0;
      switch (t.value) {
        case "+": r = a + b; break;
        case "-": r = a - b; break;
        case "*": r = a * b; break;
        case "/":
          if (b === 0) return { ok: false, error: "Error" };
          r = a / b;
          break;
        case "%":
          if (b === 0) return { ok: false, error: "Error" };
          r = a % b;
          break;
        case "^": r = Math.pow(a, b); break;
      }
      evalStack.push(r);
    } else if (t.type === "fn") {
      if (evalStack.length < 1) return { ok: false, error: "Error" };
      const a = evalStack.pop()!;
      let r = 0;
      switch (t.value) {
        case "sqrt":
          if (a < 0) return { ok: false, error: "Error" };
          r = Math.sqrt(a);
          break;
        case "sin": r = Math.sin((a * Math.PI) / 180); break;
        case "cos": r = Math.cos((a * Math.PI) / 180); break;
        case "tan": r = Math.tan((a * Math.PI) / 180); break;
        case "log":
          if (a <= 0) return { ok: false, error: "Error" };
          r = Math.log10(a);
          break;
        case "ln":
          if (a <= 0) return { ok: false, error: "Error" };
          r = Math.log(a);
          break;
      }
      evalStack.push(r);
    }
  }

  if (evalStack.length !== 1 || !isFinite(evalStack[0])) return { ok: false, error: "Error" };
  const raw = evalStack[0];
  // Format clean floating point (e.g. 0.1 + 0.2 -> 0.3)
  const rounded = Math.round(raw * 1e10) / 1e10;
  return { ok: true, result: rounded, display: String(rounded) };
}


