import { describe, expect, it } from "vitest";
import { parseImportCsv } from "./lib/csv-import.js";

describe("CSV import parsing", () => {
  const normalize = (header: string) => header.toLowerCase().replace(/[\s_]+/g, "");

  it("parses valid rows and quoted commas", () => {
    expect(parseImportCsv("Name,Username\n\"Ada, Obi\",ada", normalize)).toEqual([
      { name: "Ada, Obi", username: "ada" },
    ]);
  });

  it("accepts a UTF-8 BOM before the header", () => {
    expect(parseImportCsv("\uFEFFfullName\nAda Obi", normalize)).toEqual([{ fullname: "Ada Obi" }]);
  });

  it("parses a full 500-row upload", () => {
    const csv = `name\n${Array.from({ length: 500 }, (_, i) => `Student ${i + 1}`).join("\n")}`;
    expect(parseImportCsv(csv, normalize)).toHaveLength(500);
  });

  it("rejects malformed CSV rows", () => {
    expect(() => parseImportCsv('name,username\nAda,"unfinished', normalize)).toThrow();
  });
});
