import type { Request } from "express";
import { prisma } from "./db.js";

export async function audit(
  req: Request,
  action: string,
  entity?: string,
  entityId?: string,
  details?: Record<string, unknown>
) {
  await prisma.auditLog.create({
    data: {
      actorId: req.user?.id ?? null,
      action,
      entity,
      entityId,
      details: details as any,
      ipAddress: req.ip,
    },
  });
}
