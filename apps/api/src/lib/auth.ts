import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { Role } from "@cbt/shared";
import { prisma } from "./db.js";
import { env } from "./env.js";
import { fakeVerify, hashPassword, verifyPassword } from "./password.js";

export { fakeVerify, hashPassword, verifyPassword };

export const COOKIE_NAME = "cbt_session";
export const LOGIN_FAILURE_MESSAGE = "Wrong username or password. Check and try again.";

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; username: string; fullName: string; role: Role; mustChangePassword: boolean };
      sessionId?: string;
    }
  }
}

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export function generatePassword(length = 8): string {
  // Avoids look-alike characters (0/O, 1/l/I) so printed credentials are readable.
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < length; i++) out += chars[crypto.randomInt(chars.length)];
  return out;
}

export async function createSession(userId: string, req: Request) {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + env.sessionHours * 3600_000);
  await prisma.session.create({
    data: {
      tokenHash: sha256(token),
      userId,
      expiresAt,
      ipAddress: req.ip,
      userAgent: req.get("user-agent")?.slice(0, 200),
    },
  });
  return { token, expiresAt };
}

export async function login(username: string, password: string, portal: "student" | "staff") {
  const user = await prisma.user.findFirst({ where: { username: { equals: username.trim(), mode: "insensitive" } } });
  const fail = { ok: false as const, message: LOGIN_FAILURE_MESSAGE };
  if (!user) {
    await fakeVerify(password); // same response time as a real check
    return fail;
  }
  const valid = await verifyPassword(password, user.passwordHash);
  const portalMatches = portal === "student" ? user.role === "STUDENT" : user.role === "ADMIN" || user.role === "TEACHER";
  if (!valid || !user.active || !portalMatches) return fail;
  await prisma.user.update({
    where: { id: user.id },
    data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  return { ok: true as const, user };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) return next();
    const session = await prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: true },
    });
    if (!session || session.expiresAt < new Date() || !session.user.active) return next();
    req.user = {
      id: session.user.id,
      username: session.user.username,
      fullName: session.user.fullName,
      role: session.user.role,
      mustChangePassword: session.user.mustChangePassword,
    };
    req.sessionId = session.id;
    next();
  } catch (e) {
    next(e);
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Not signed in" });
  next();
}

/** Enforced on the server for every protected route. */
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Not signed in" });
    if (req.user.mustChangePassword) return res.status(403).json({ error: "Password change required", code: "MUST_CHANGE_PASSWORD" });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: "You do not have permission to do this" });
    next();
  };
}

export async function purgeExpiredSessions() {
  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}
