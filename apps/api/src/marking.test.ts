import { describe, expect, it } from "vitest";
import {
  computeDeadline,
  isPastDeadline,
  markAttempt,
  shuffled,
  gradeFor,
  calculateFinalScore,
  calculateExamSummary,
  calculateQuestionStats,
} from "./lib/marking";

const q = (id: string, marks: number, correct: string) => ({

  id,
  marks,
  options: ["a", "b", "c"].map((o) => ({ id: `${id}-${o}`, isCorrect: o === correct })),
});
const questions = [q("q1", 2, "a"), q("q2", 3, "b"), q("q3", 1, "c")];
const noNeg = { enabled: false, fraction: 0 };

describe("markAttempt", () => {
  it("scores correct answers by marks and counts the rest", () => {
    const r = markAttempt(questions, { q1: "q1-a", q2: "q2-a" }, noNeg);
    expect(r).toEqual({ score: 2, objectiveScore: 2, objectiveMarks: 6, essayMarks: 0, totalMarks: 6, correct: 1, wrong: 1, unanswered: 1 });
  });
  it("treats null and missing answers as unanswered", () => {
    const r = markAttempt(questions, { q1: null }, noNeg);
    expect(r.unanswered).toBe(3);
    expect(r.score).toBe(0);
  });
  it("deducts a fraction of the marks for wrong answers only", () => {
    const r = markAttempt(questions, { q1: "q1-a", q2: "q2-c" }, { enabled: true, fraction: 0.25 });
    expect(r.score).toBe(1.25); // 2 - 3*0.25
  });
  it("never goes below zero", () => {
    const r = markAttempt(questions, { q1: "q1-b", q2: "q2-a", q3: "q3-a" }, { enabled: true, fraction: 1 });
    expect(r.score).toBe(0);
  });
  it("counts an option that is not in the question as wrong", () => {
    expect(markAttempt(questions, { q1: "nonsense" }, noNeg).wrong).toBe(1);
  });
  it("is repeatable", () => {
    const a = { q1: "q1-a", q2: "q2-b", q3: "q3-a" };
    const r1 = markAttempt(questions, a, noNeg);
    const r2 = markAttempt(questions, a, noNeg);
    expect(r1).toEqual(r2);
  });
});

describe("deadlines", () => {
  const start = new Date("2026-11-02T08:00:00Z");
  it("uses the duration when the window is wide", () => {
    expect(computeDeadline(start, 45, new Date("2026-11-02T12:00:00Z")).toISOString()).toBe("2026-11-02T08:45:00.000Z");
  });
  it("is cut off at the exam end for late starters", () => {
    const late = new Date("2026-11-02T09:50:00Z");
    expect(computeDeadline(late, 45, new Date("2026-11-02T10:00:00Z")).toISOString()).toBe("2026-11-02T10:00:00.000Z");
  });
  it("allows a short grace period then enforces the deadline", () => {
    const d = new Date("2026-11-02T08:45:00Z");
    expect(isPastDeadline(new Date("2026-11-02T08:45:03Z"), d)).toBe(false);
    expect(isPastDeadline(new Date("2026-11-02T08:45:06Z"), d)).toBe(true);
  });
});

describe("shuffled", () => {
  it("keeps every item and does not mutate the input", () => {
    const input = [1, 2, 3, 4, 5];
    const out = shuffled(input);
    expect([...out].sort()).toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("gradeFor", () => {
  it("assigns correct grades based on default scale thresholds", () => {
    expect(gradeFor(100)).toEqual({ grade: "A", remark: "Excellent" });
    expect(gradeFor(70)).toEqual({ grade: "A", remark: "Excellent" });
    expect(gradeFor(69.9)).toEqual({ grade: "B", remark: "Very Good" });
    expect(gradeFor(60)).toEqual({ grade: "B", remark: "Very Good" });
    expect(gradeFor(50)).toEqual({ grade: "C", remark: "Credit" });
    expect(gradeFor(45)).toEqual({ grade: "D", remark: "Pass" });
    expect(gradeFor(40)).toEqual({ grade: "E", remark: "Fair" });
    expect(gradeFor(39.9)).toEqual({ grade: "F", remark: "Fail" });
    expect(gradeFor(0)).toEqual({ grade: "F", remark: "Fail" });
  });

  it("handles custom grading scales", () => {
    const custom = [
      { grade: "DISTINCTION", min: 75, remark: "Distinction" },
      { grade: "MERIT", min: 50, remark: "Merit" },
      { grade: "FAIL", min: 0, remark: "Fail" },
    ];
    expect(gradeFor(80, custom)).toEqual({ grade: "DISTINCTION", remark: "Distinction" });
    expect(gradeFor(55, custom)).toEqual({ grade: "MERIT", remark: "Merit" });
    expect(gradeFor(45, custom)).toEqual({ grade: "FAIL", remark: "Fail" });
  });
});

describe("calculateFinalScore", () => {
  it("applies score adjustments accurately", () => {
    expect(calculateFinalScore(30, [{ delta: 5 }], 50)).toBe(35);
    expect(calculateFinalScore(30, [{ delta: -10 }], 50)).toBe(20);
    expect(calculateFinalScore(30, [{ delta: 5 }, { delta: -2 }], 50)).toBe(33);
  });

  it("clamps final score between 0 and totalMarks", () => {
    expect(calculateFinalScore(5, [{ delta: -20 }], 50)).toBe(0);
    expect(calculateFinalScore(45, [{ delta: 15 }], 50)).toBe(50);
  });
});

describe("calculateExamSummary", () => {
  it("calculates class averages, extremes, and pass rates", () => {
    const scores = [
      { score: 40, totalMarks: 50 }, // 80% (Pass)
      { score: 30, totalMarks: 50 }, // 60% (Pass)
      { score: 15, totalMarks: 50 }, // 30% (Fail)
    ];
    const summary = calculateExamSummary(scores, 50);
    expect(summary.totalAttempts).toBe(3);
    expect(summary.averageScore).toBe(28.3);
    expect(summary.averagePercentage).toBe(56.7);
    expect(summary.highestScore).toBe(40);
    expect(summary.lowestScore).toBe(15);
    expect(summary.passedCount).toBe(2);
    expect(summary.failedCount).toBe(1);
    expect(summary.passRate).toBe(67);
  });

  it("handles empty scores safely", () => {
    expect(calculateExamSummary([])).toEqual({
      totalAttempts: 0,
      submittedCount: 0,
      averageScore: 0,
      averagePercentage: 0,
      highestScore: 0,
      lowestScore: 0,
      passRate: 0,
      passedCount: 0,
      failedCount: 0,
    });
  });
});

describe("calculateQuestionStats", () => {
  it("computes per-question statistics including most-chosen wrong option", () => {

    const qList = [
      {
        id: "q1",
        text: "What is 2+2?",
        marks: 1,
        options: [
          { id: "o1", text: "4", isCorrect: true },
          { id: "o2", text: "5", isCorrect: false },
          { id: "o3", text: "22", isCorrect: false },
        ],
      },
    ];
    const attempts = [
      { answers: [{ examQuestionId: "q1", selectedOptionId: "o1" }] }, // correct
      { answers: [{ examQuestionId: "q1", selectedOptionId: "o2" }] }, // wrong (o2)
      { answers: [{ examQuestionId: "q1", selectedOptionId: "o2" }] }, // wrong (o2)
      { answers: [{ examQuestionId: "q1", selectedOptionId: null }] }, // unanswered
    ];
    const stats = calculateQuestionStats(qList, attempts);
    expect(stats[0]).toEqual({
      questionId: "q1",
      text: "What is 2+2?",
      marks: 1,
      totalAnswered: 3,
      correctCount: 1,
      wrongCount: 2,
      unansweredCount: 1,
      percentCorrect: 25,
      mostChosenWrongOption: { id: "o2", text: "5", count: 2 },
    });
  });
});

