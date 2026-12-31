import bcrypt from "bcryptjs";
import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./lib/password";

describe("password hashing", () => {
  it("verifies the right password and rejects a wrong one", async () => {
    const h = await hashPassword("correct horse 42");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse 42", h)).toBe(true);
    expect(await verifyPassword("correct horse 43", h)).toBe(false);
  });
  it("uses a fresh salt every time", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });
  it("still accepts hashes created by the earlier bcrypt version", async () => {
    const legacy = await bcrypt.hash("old-password-1", 4);
    expect(await verifyPassword("old-password-1", legacy)).toBe(true);
    expect(await verifyPassword("nope", legacy)).toBe(false);
  });
});
