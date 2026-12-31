import { describe, expect, it } from "vitest";
import { examCreateSchema, examUpdateSchema, questionSchema } from "@cbt/shared";

const id = "3f2b8c1e-9a4d-4e0b-8f6a-1c2d3e4f5a6b";
const exam = {
  title: "First Term Maths",
  subjectId: id,
  classIds: [id],
  startAt: "2026-11-02T08:00:00.000Z",
  endAt: "2026-11-02T10:00:00.000Z",
  durationMinutes: 45,
};

describe("question validation", () => {
  const opts = (correct: number[]) => [0, 1, 2].map((i) => ({ text: `opt ${i}`, isCorrect: correct.includes(i) }));
  it("requires exactly one correct option", () => {
    expect(questionSchema.safeParse({ text: "2 + 2 = ?", options: opts([]) }).success).toBe(false);
    expect(questionSchema.safeParse({ text: "2 + 2 = ?", options: opts([0, 1]) }).success).toBe(false);
    expect(questionSchema.safeParse({ text: "2 + 2 = ?", options: opts([1]) }).success).toBe(true);
  });
  it("needs at least two options and applies defaults", () => {
    expect(questionSchema.safeParse({ text: "2 + 2 = ?", options: [{ text: "4", isCorrect: true }] }).success).toBe(false);
    const r = questionSchema.parse({ text: "2 + 2 = ?", options: opts([0]) });
    expect(r.marks).toBe(1);
    expect(r.difficulty).toBe("MEDIUM");
  });
});

describe("exam validation", () => {
  it("accepts a valid exam and applies safe defaults", () => {
    const r = examCreateSchema.parse(exam);
    expect(r.shuffleQuestions).toBe(true);
    expect(r.resultRelease).toBe("AFTER_APPROVAL");
    expect(r.negativeMarking).toBe(false);
  });
  it("rejects an end time before the start time", () => {
    expect(examCreateSchema.safeParse({ ...exam, endAt: "2026-11-02T07:00:00.000Z" }).success).toBe(false);
  });
  it("rejects zero duration and non-ISO dates", () => {
    expect(examCreateSchema.safeParse({ ...exam, durationMinutes: 0 }).success).toBe(false);
    expect(examCreateSchema.safeParse({ ...exam, startAt: "tomorrow" }).success).toBe(false);
  });
  it("does not allow the subject to change on update", () => {
    expect(examUpdateSchema.parse({ title: "New title", subjectId: id })).toEqual({ title: "New title" });
  });
});
