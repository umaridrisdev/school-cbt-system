import { parse } from "csv-parse/sync";

/** Parse a headered CSV upload, handling spreadsheet BOMs and whitespace. */
export function parseImportCsv(csv: string, normalizeHeader: (header: string) => string, relaxColumnCount = false) {
  return parse(csv, {
    bom: true,
    columns: (headers: string[]) => headers.map((header) => normalizeHeader(header.trim())),
    skip_empty_lines: true,
    trim: true,
    relax_column_count: relaxColumnCount,
  }) as Record<string, string>[];
}
