import { describe, expect, it, vi } from "vitest";
import { errorHandler } from "./lib/http.js";

function invokeErrorHandler(error: unknown) {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  errorHandler(error, {} as never, res as never, vi.fn());
  return res;
}

describe("API error responses for failed deletes", () => {
  it.each([
    { code: "P2003" },
    { code: "P2014" },
    { name: "PrismaClientUnknownRequestError", message: "Foreign key restricted (SQLSTATE 23001)" },
    { name: "PrismaClientUnknownRequestError", message: "Foreign key violation (SQLSTATE 23503)" },
  ])("maps database relation errors to a plain conflict", (error) => {
    const res = invokeErrorHandler({ ...error, meta: { field_name: "private database detail" } });
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: "This record is still in use and cannot be deleted. Remove or hide the related records first.",
    });
    expect(JSON.stringify(res.json.mock.calls[0])).not.toContain("private database detail");
  });

  it("does not expose raw database errors for other unexpected failures", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = invokeErrorHandler(new Error("private database detail"));
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Unexpected server error" });
    log.mockRestore();
  });
});
