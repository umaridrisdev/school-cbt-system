import { afterEach, describe, expect, it, vi } from "vitest";
import { assertTestDatabase } from "./lib/test-database.js";

describe("test database guard", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("refuses another database before a client can be created", () => {
    vi.stubEnv("DATABASE_URL", "postgresql://cbt_test@localhost:5432/school_copy");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(() => assertTestDatabase()).toThrow("Refusing database operation");
    expect(log).toHaveBeenCalledWith("Database: school_copy");
  });

  it("refuses the test database when it is not owned by cbt_test", () => {
    vi.stubEnv("DATABASE_URL", "postgresql://other_role@localhost:5432/darussaada_cbt_test");
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(() => assertTestDatabase()).toThrow("Refusing database operation");
  });
});
