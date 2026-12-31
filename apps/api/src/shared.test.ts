import { describe, expect, it } from "vitest";
import { createUserSchema, csvImportSchema, loginSchema, passwordSchema, DEFAULT_GRADING_SCALE, normalizeGradingScale } from "@cbt/shared";

describe("shared validation", () => {
  it("rejects short passwords", () => {
    expect(passwordSchema.safeParse("short").success).toBe(false);
    expect(passwordSchema.safeParse("long-enough-1").success).toBe(true);
  });
  it("requires username, password and portal to log in", () => {
    expect(loginSchema.safeParse({ username: "", password: "x", portal: "student" }).success).toBe(false);
    expect(loginSchema.safeParse({ username: "ada", password: "x", portal: "student" }).success).toBe(true);
    expect(loginSchema.safeParse({ username: "ada", password: "x", portal: "other" }).success).toBe(false);
  });
  it("rejects usernames with spaces or symbols", () => {
    const base = { fullName: "Ada Obi", role: "STUDENT" };
    expect(createUserSchema.safeParse({ ...base, username: "ada obi" }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...base, username: "ada.obi" }).success).toBe(true);
  });
  it("rejects unknown roles", () => {
    expect(createUserSchema.safeParse({ username: "abc", fullName: "Ada Obi", role: "OWNER" }).success).toBe(false);
  });
  it("requires a class id for CSV import", () => {
    expect(csvImportSchema.safeParse({ csv: "fullName\nAda", classId: "nope" }).success).toBe(false);
  });
  it("uses the default grading scale when stored grades are empty or invalid", () => {
    expect(normalizeGradingScale([])).toEqual(DEFAULT_GRADING_SCALE);
    expect(normalizeGradingScale(null)).toEqual(DEFAULT_GRADING_SCALE);
    const custom = [{ grade: "A1", min: 80, remark: "Excellent" }];
    expect(normalizeGradingScale(custom)).toEqual(custom);
  });
});
