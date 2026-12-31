import { describe, expect, it } from "vitest";
import { validateSeedAdminCredentials } from "../prisma/seed-validation.js";

describe("seed administrator credential validation", () => {
  it("accepts a non-default username and a strong non-placeholder password", () => {
    expect(() => validateSeedAdminCredentials("school-admin", "OliveRiver!93-Winter")).not.toThrow();
  });

  it("rejects the default admin username case-insensitively", () => {
    expect(() => validateSeedAdminCredentials(" Admin ", "OliveRiver!93-Winter")).toThrow(/cannot be "admin"/);
  });

  it("rejects a missing username", () => {
    expect(() => validateSeedAdminCredentials(" ", "OliveRiver!93-Winter")).toThrow(/SEED_ADMIN_USERNAME/);
  });

  it("requires at least 12 password characters", () => {
    expect(() => validateSeedAdminCredentials("school-admin", "short-pass")).toThrow(/at least 12/);
  });

  it("rejects the old example password", () => {
    expect(() => validateSeedAdminCredentials("school-admin", "ChangeMe-Now-123")).toThrow(/placeholder/);
  });

  it.each(["replace-me-with-a-password", "YourPassword123", "placeholder-value-123"]) (
    "rejects placeholder password %s",
    (password) => expect(() => validateSeedAdminCredentials("school-admin", password)).toThrow(/placeholder/),
  );
});
