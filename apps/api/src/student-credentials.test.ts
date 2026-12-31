import { describe, expect, it } from "vitest";
import { clearLoginFailureStateForTests, isPairBlocked, recordLoginFailure } from "./lib/auth-security.js";
import { generateStudentPassword, STUDENT_PASSWORD_ALPHABET, studentUsernameBase, uniqueStudentUsername } from "./lib/student-credentials.js";

describe("student login details", () => {
  it("uses normalized admission numbers, including slash, dash and dots", () => {
    expect(uniqueStudentUsername("Ada Lovelace", new Set(), "AB/12-3.4")).toBe("ab/12-3.4");
  });
  it("makes readable first.last usernames and resolves case-insensitive duplicates", () => {
    expect(studentUsernameBase("Ada   Lovelace Byron")).toBe("ada.lovelace");
    expect(uniqueStudentUsername("Ada Lovelace", new Set(["ADA.LOVELACE"]))).toBe("ada.lovelace2");
  });
  it("normalizes accents and spaces in names", () => {
    expect(studentUsernameBase("  Élodie   O’Connor ")).toBe("elodie.oconnor");
    expect(uniqueStudentUsername("Élodie O’Connor", new Set())).toBe("elodie.oconnor");
  });
  it("returns null for a duplicate or invalid admission number", () => {
    expect(uniqueStudentUsername("A B", new Set(["ab/12"]), "AB/12")).toBeNull();
    expect(uniqueStudentUsername("A B", new Set(), "A B")).toBeNull();
  });
  it("generates six lower-case, unambiguous characters", () => {
    const password = generateStudentPassword();
    expect(password).toHaveLength(6);
    expect(password).toMatch(new RegExp(`^[${STUDENT_PASSWORD_ALPHABET}]{6}$`));
    expect(password).not.toMatch(/[oil01]/);
  });
  it("rate-limits brute force against six-character passwords to five guesses per five minutes", () => {
    clearLoginFailureStateForTests();
    const start = 1_900_000_000_000;
    let guesses = 0;
    for (let block = 0; block < 12; block++) {
      const time = start + block * 5 * 60_000;
      for (let attempt = 0; attempt < 5; attempt++) {
        expect(isPairBlocked("student/12-3.4", "192.0.2.10", time)).toBe(false);
        recordLoginFailure("student/12-3.4", "STUDENT", "192.0.2.10", time);
        guesses++;
      }
      expect(isPairBlocked("student/12-3.4", "192.0.2.10", time + 1)).toBe(true);
    }
    expect(guesses).toBe(60);
    clearLoginFailureStateForTests();
  });
});
