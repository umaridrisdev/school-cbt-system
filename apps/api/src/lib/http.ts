import type { NextFunction, Request, Response } from "express";
import { ZodError, type ZodTypeAny, type z } from "zod";

export const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  return schema.parse(data);
}

function isRelationConstraintError(err: any) {
  if (err?.code === "P2003" || err?.code === "P2014") return true;
  // Prisma can wrap a PostgreSQL RESTRICT violation in
  // PrismaClientUnknownRequestError without exposing `code` as a property.
  return typeof err?.message === "string" && /\b(?:23001|23503)\b/.test(err.message);
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: err.issues.map((i) => i.message).join("; "), issues: err.issues });
  }
  if (err?.code === "P2002") return res.status(409).json({ error: "That record already exists" });
  if (err?.code === "P2025") return res.status(404).json({ error: "Record not found" });
  // These expected relation errors occur when deleting records that still
  // have history or dependent records. PostgreSQL SQLSTATE 23001 is RESTRICT;
  // 23503 is foreign_key_violation.
  if (isRelationConstraintError(err))
    return res.status(409).json({ error: "This record is still in use and cannot be deleted. Remove or hide the related records first." });
  console.error(err);
  res.status(500).json({ error: "Unexpected server error" });
}
