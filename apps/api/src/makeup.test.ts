import { describe, expect, it } from "vitest";
import { countsTowardResults, nextMakeupAttemptNumber } from "./lib/makeup.js";

describe("make-up sittings", () => {
  it("grants the next numbered sitting only after a void", () => {
    expect(nextMakeupAttemptNumber({ attemptNumber: 1, status: "VOIDED", retakeGranted: true })).toBe(2);
    expect(nextMakeupAttemptNumber({ attemptNumber: 1, status: "SUBMITTED", retakeGranted: true })).toBeNull();
    expect(nextMakeupAttemptNumber({ attemptNumber: 1, status: "VOIDED", retakeGranted: false })).toBeNull();
  });

  it("keeps voided sittings out of scored results", () => {
    expect(countsTowardResults("SUBMITTED")).toBe(true);
    expect(countsTowardResults("EXPIRED")).toBe(true);
    expect(countsTowardResults("VOIDED")).toBe(false);
  });
});
