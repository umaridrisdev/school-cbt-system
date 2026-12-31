import { Router } from "express";
import rateLimit from "express-rate-limit";
import { changePasswordSchema, loginSchema } from "@cbt/shared";
import { prisma } from "../lib/db.js";
import { COOKIE_NAME, createSession, fakeVerify, hashPassword, LOGIN_FAILURE_MESSAGE, login, requireAuth, verifyPassword } from "../lib/auth.js";
import { env } from "../lib/env.js";
import { audit } from "../lib/audit.js";
import { parse, wrap } from "../lib/http.js";
import { isIpAllowed, isPairBlocked, normalizeIp, recordLoginFailure, staffDelayForIp } from "../lib/auth-security.js";

export const authRouter = Router();

// Global per-IP limit; the account-specific student throttle below is independent.
const loginLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts. Please wait a minute." },
});

authRouter.post(
  "/login",
  loginLimiter,
  wrap(async (req, res) => {
    const { username, password, portal } = parse(loginSchema, req.body);
    const throttleUsername = username.trim().toLowerCase();
    const ip = normalizeIp(req.ip || "unknown");
    if (portal === "staff" && !isIpAllowed(ip, env.staffAllowedCidrs)) {
      await fakeVerify(password);
      const failure = recordLoginFailure(throttleUsername, "TEACHER", ip);
      await prisma.auditLog.create({ data: { action: "STAFF_LOGIN_BLOCKED_IP", details: {}, ipAddress: ip } });
      if (failure.suspicious) {
        await prisma.auditLog.create({ data: { action: "STAFF_LOGIN_SUSPICIOUS", details: { username: throttleUsername }, ipAddress: ip } });
      }
      return res.status(401).json({ error: LOGIN_FAILURE_MESSAGE });
    }

    const account = await prisma.user.findFirst({ where: { username: { equals: username.trim(), mode: "insensitive" } } });
    const pairBlocked = account?.role === "STUDENT" && isPairBlocked(throttleUsername, ip);
    if (pairBlocked) {
      await fakeVerify(password);
      await prisma.auditLog.create({
        data: { action: portal === "staff" ? "STAFF_LOGIN_FAILED" : "LOGIN_FAILED", details: { username: throttleUsername, blockedPair: true }, ipAddress: ip },
      });
      return res.status(401).json({ error: LOGIN_FAILURE_MESSAGE });
    }

    if (portal === "staff") {
      const delay = staffDelayForIp(ip);
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    }

    const result = await login(username, password, portal);
    if (!result.ok) {
      const role = account?.role === "ADMIN" || account?.role === "TEACHER" ? account.role : "STUDENT";
      const failure = recordLoginFailure(username, role, ip);
      await prisma.auditLog.create({
        data: { action: portal === "staff" ? "STAFF_LOGIN_FAILED" : "LOGIN_FAILED", details: { username }, ipAddress: ip },
      });
      if (failure.suspicious) {
        await prisma.auditLog.create({ data: { action: "STAFF_LOGIN_SUSPICIOUS", details: { username }, ipAddress: ip } });
      }
      return res.status(401).json({ error: LOGIN_FAILURE_MESSAGE });
    }
    const { token, expiresAt } = await createSession(result.user.id, req);
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "strict",
      secure: env.cookieSecure,
      expires: expiresAt,
    });
    req.user = { ...result.user, role: result.user.role };
    await audit(req, "LOGIN", "User", result.user.id);
    res.json({
      user: {
        id: result.user.id,
        username: result.user.username,
        fullName: result.user.fullName,
        role: result.user.role,
        mustChangePassword: result.user.mustChangePassword,
      },
    });
  })
);

authRouter.post(
  "/logout",
  wrap(async (req, res) => {
    if (req.sessionId) await prisma.session.deleteMany({ where: { id: req.sessionId } });
    res.clearCookie(COOKIE_NAME);
    res.json({ ok: true });
  })
);

authRouter.get("/me", (req, res) => {
  if (!req.user) return res.status(401).json({ error: "Not signed in" });
  res.json({ user: req.user });
});

authRouter.post(
  "/change-password",
  requireAuth,
  wrap(async (req, res) => {
    const { currentPassword, newPassword } = parse(changePasswordSchema, req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!(await verifyPassword(currentPassword, user.passwordHash)))
      return res.status(400).json({ error: "Current password is incorrect" });
    if (currentPassword === newPassword)
      return res.status(400).json({ error: "New password must be different" });
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false },
    });
    // Sign out every other device after a password change.
    await prisma.session.deleteMany({ where: { userId: user.id, id: { not: req.sessionId } } });
    await audit(req, "PASSWORD_CHANGED", "User", user.id);
    res.json({ ok: true });
  })
);
