/**
 * Phase 6 unit tests:
 *   - Assessment overlap detection (CA vs EXAM, boundary behaviour)
 *   - Paper-code generation and normalisation
 *   - Term-weight validation and warning
 *   - markAttempt with essay questions
 *   - Calculator parser (basic and scientific)
 */
import { describe, expect, it } from "vitest";
import {
  checkAssessmentOverlap,
  validateTermWeights,
  normalizePaperCode,
  generatePaperCode,
  evaluateCalculation,
  UNAMBIGUOUS_PAPER_CHARS,
  type ExamOverlapCandidate,
  type ExistingExamForOverlap,
} from "@cbt/shared";
import { markAttempt } from "./lib/marking";

// ---- Overlap detection ----

const baseCandidate: ExamOverlapCandidate = {
  id: "candidate-id",
  kind: "CA",
  startAt: "2026-11-02T08:00:00Z",
  endAt:   "2026-11-02T10:00:00Z",
  classIds: ["class-1"],
};

const overlappingExam: ExistingExamForOverlap = {
  id: "exam-1",
  title: "Term Exam",
  kind: "EXAM",
  startAt: "2026-11-02T09:00:00Z",
  endAt:   "2026-11-02T11:00:00Z",
  classes: [{ classId: "class-1" }],
};

describe("checkAssessmentOverlap", () => {
  it("detects a CA/EXAM overlap sharing a class", () => {
    const r = checkAssessmentOverlap(baseCandidate, [overlappingExam]);
    expect(r.overlap).toBe(true);
    expect(r.conflict?.title).toBe("Term Exam");
  });

  it("allows touching boundaries (end == other start) – no overlap", () => {
    const touching: ExistingExamForOverlap = {
      ...overlappingExam,
      startAt: "2026-11-02T10:00:00Z",
      endAt:   "2026-11-02T12:00:00Z",
    };
    expect(checkAssessmentOverlap(baseCandidate, [touching]).overlap).toBe(false);
  });

  it("ignores two exams of the same kind (CA vs CA)", () => {
    const sameKind: ExistingExamForOverlap = { ...overlappingExam, kind: "CA" };
    expect(checkAssessmentOverlap(baseCandidate, [sameKind]).overlap).toBe(false);
  });

  it("ignores conflicts for a different class", () => {
    const different: ExistingExamForOverlap = {
      ...overlappingExam,
      classes: [{ classId: "class-99" }],
    };
    expect(checkAssessmentOverlap(baseCandidate, [different]).overlap).toBe(false);
  });

  it("skips the candidate's own id when checking (edit scenario)", () => {
    const self: ExistingExamForOverlap = { ...overlappingExam, id: "candidate-id" };
    expect(checkAssessmentOverlap(baseCandidate, [self]).overlap).toBe(false);
  });

  it("returns no overlap for an empty existing list", () => {
    expect(checkAssessmentOverlap(baseCandidate, []).overlap).toBe(false);
  });
});

// ---- Paper code ----

describe("paper code", () => {
  it("generates codes of the requested length using unambiguous chars only", () => {
    for (let i = 0; i < 20; i++) {
      const code = generatePaperCode(5);
      expect(code).toHaveLength(5);
      for (const ch of code) {
        expect(UNAMBIGUOUS_PAPER_CHARS.includes(ch)).toBe(true);
      }
    }
  });

  it("normalises codes: uppercases, removes spaces and hyphens", () => {
    expect(normalizePaperCode("ab c-d")).toBe("ABCD");
    expect(normalizePaperCode("  XY Z  ")).toBe("XYZ");
    expect(normalizePaperCode("")).toBe("");
  });
});

// ---- Term weight validation ----

describe("validateTermWeights", () => {
  it("accepts weights that sum to exactly 100", () => {
    const r = validateTermWeights([
      { kind: "CA" as const, weightMarks: 40 },
      { kind: "EXAM" as const, weightMarks: 60 },
    ]);
    expect(r.valid).toBe(true);
    expect(r.totalWeight).toBe(100);
    expect(r.warning).toBeUndefined();
  });

  it("warns when weights do not sum to 100", () => {
    const r = validateTermWeights([
      { kind: "CA" as const, weightMarks: 20 },
      { kind: "EXAM" as const, weightMarks: 60 },
    ]);
    expect(r.valid).toBe(false);
    expect(r.totalWeight).toBe(80);
    expect(r.warning).toMatch(/80%/);
  });

  it("handles an empty assessment list", () => {
    const r = validateTermWeights([]);
    expect(r.valid).toBe(false);
    expect(r.totalWeight).toBe(0);
  });
});

// ---- markAttempt with essay questions ----

const essayQ = { id: "eq1", type: "ESSAY" as const, marks: 10, options: [] };
const mcqQ   = { id: "mq1", type: "MCQ"   as const, marks: 5,  options: [{ id: "o-correct", isCorrect: true }, { id: "o-wrong", isCorrect: false }] };
const noNeg  = { enabled: false, fraction: 0 };

describe("markAttempt with essays", () => {
  it("does not score essay questions in the objective pass, but adds their marks to totalMarks", () => {
    const r = markAttempt([essayQ, mcqQ], { mq1: "o-correct" }, noNeg);
    expect(r.objectiveScore).toBe(5);
    expect(r.essayMarks).toBe(10);
    expect(r.totalMarks).toBe(15);
    expect(r.correct).toBe(1);
    expect(r.wrong).toBe(0);
    expect(r.unanswered).toBe(0);
  });

  it("does not count essay questions towards the unanswered counter", () => {
    const r = markAttempt([essayQ], {}, noNeg);
    expect(r.unanswered).toBe(0);
    expect(r.essayMarks).toBe(10);
  });
});

// ---- Calculator parser ----

const calc = (expr: string, sci = false) => {
  const r = evaluateCalculation(expr, sci);
  if (!r.ok) throw new Error(`Expected ok calculation for "${expr}", got error: ${r.error}`);
  return r.result;
};

describe("evaluateCalculation - basic operations", () => {
  it("adds, subtracts, multiplies, divides", () => {
    expect(calc("2 + 3")).toBe(5);
    expect(calc("10 - 4")).toBe(6);
    expect(calc("3 * 4")).toBe(12);
    expect(calc("10 / 4")).toBe(2.5);
  });

  it("respects operator precedence", () => {
    expect(calc("2 + 3 * 4")).toBe(14);
    expect(calc("(2 + 3) * 4")).toBe(20);
  });

  it("handles unary minus", () => {
    expect(calc("-5 + 10")).toBe(5);
  });

  it("returns an error for division by zero", () => {
    expect(evaluateCalculation("5 / 0").ok).toBe(false);
  });

  it("returns an error for invalid input", () => {
    expect(evaluateCalculation("2 + abc").ok).toBe(false);
  });

  it("handles empty input gracefully", () => {
    const r = evaluateCalculation("");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.result).toBe(0);
    }
  });
});

describe("evaluateCalculation - scientific functions", () => {
  it("computes sqrt", () => {
    expect(calc("sqrt(9)", true)).toBe(3);
  });

  it("computes sin and cos in degrees", () => {
    const sinR = evaluateCalculation("sin(90)", true);
    expect(sinR.ok && Math.abs((sinR as any).result - 1) < 1e-10).toBe(true);
    const cosR = evaluateCalculation("cos(0)", true);
    expect(cosR.ok && Math.abs((cosR as any).result - 1) < 1e-10).toBe(true);
  });

  it("computes log10 and ln", () => {
    const logR = evaluateCalculation("log(100)", true);
    expect(logR.ok && Math.abs((logR as any).result - 2) < 1e-10).toBe(true);
    const lnR = evaluateCalculation("ln(1)", true);
    expect(lnR.ok && Math.abs((lnR as any).result) < 1e-10).toBe(true);
  });

  it("errors on scientific functions when isScientific=false", () => {
    expect(evaluateCalculation("sqrt(9)", false).ok).toBe(false);
  });

  it("raises to a power with ^", () => {
    expect(calc("2^10", true)).toBe(1024);
  });
});

