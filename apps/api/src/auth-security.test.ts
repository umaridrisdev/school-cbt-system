import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";
import { prisma } from "./lib/db.js";
import { env } from "./lib/env.js";
import { hashPassword } from "./lib/password.js";
import {
  clearLoginFailureStateForTests,
  isIpAllowed,
  isPairBlocked,
  normalizeIp,
  recordLoginFailure,
  staffDelayForIp,
} from "./lib/auth-security.js";

const MESSAGE = "Wrong username or password. Check and try again.";
const app = createApp();

describe("login security", () => {
  beforeEach(() => {
    clearLoginFailureStateForTests();
    vi.restoreAllMocks();
  });

  it("normalizes IPv4-mapped addresses and checks IPv4/CIDR allowlists", () => {
    expect(normalizeIp("::ffff:127.0.0.1")).toBe("127.0.0.1");
    expect(isIpAllowed("::ffff:192.168.1.20", "192.168.1.0/24")).toBe(true);
    expect(isIpAllowed("192.168.2.20", "192.168.1.0/24")).toBe(false);
    expect(isIpAllowed("::1", "::1/128")).toBe(true);
    expect(isIpAllowed("127.0.0.1", undefined)).toBe(true);
    expect(isIpAllowed("192.168.1.20", undefined)).toBe(false);
  });

  it("blocks only the same student username and IP, then expires after five minutes", () => {
    const now = 1_800_000_000_000;
    for (let i = 0; i < 5; i++) recordLoginFailure("student-a", "STUDENT", "10.0.0.1", now + i);
    expect(isPairBlocked("student-a", "10.0.0.1", now + 10)).toBe(true);
    expect(isPairBlocked("student-a", "10.0.0.2", now + 10)).toBe(false);
    expect(isPairBlocked("student-b", "10.0.0.1", now + 10)).toBe(false);
    expect(isPairBlocked("Student-A", "10.0.0.1", now + 10)).toBe(false);
    expect(isPairBlocked("admin", "10.0.0.1", now + 10)).toBe(false);
    expect(isPairBlocked("student-a", "10.0.0.1", now + 5 * 60_000 + 10)).toBe(false);
  });

  it("does not hard-block staff accounts and flags ten failures across IPs", () => {
    let suspicious = false;
    for (let i = 0; i < 10; i++) {
      suspicious = recordLoginFailure("teacher-a", "TEACHER", `10.0.0.${i + 1}`, 1_800_000_000_000 + i).suspicious;
    }
    expect(suspicious).toBe(true);
    expect(isPairBlocked("teacher-a", "10.0.0.1")).toBe(false);
    recordLoginFailure("teacher-b", "TEACHER", "10.0.1.1");
    const firstDelay = staffDelayForIp("10.0.1.1");
    recordLoginFailure("teacher-b", "TEACHER", "10.0.1.1");
    expect(staffDelayForIp("10.0.1.1")).toBeGreaterThan(firstDelay);
  });

  it("returns the same status and body for password, unknown user, disabled, wrong portal, blocked IP, and blocked pair", async () => {
    const passwordHash = await hashPassword("valid-password-value");
    const user = (role: "ADMIN" | "TEACHER" | "STUDENT", active = true) => ({
      id: `user-${role}`, username: `account-${role.toLowerCase()}`, fullName: "Test Account", role, active,
      passwordHash, mustChangePassword: false,
    });
    const find = vi.spyOn(prisma.user, "findFirst");
    vi.spyOn(prisma.user, "update").mockResolvedValue({} as never);
    const auditCreate = vi.spyOn(prisma.auditLog, "create").mockResolvedValue({} as never);
    const cases: Array<{ name: string; account: ReturnType<typeof user> | null; payload: Record<string, string>; allowed?: string; blockedPair?: boolean }> = [
      { name: "wrong password", account: user("STUDENT"), payload: { username: "account-student", password: "wrong-password", portal: "student" } },
      { name: "unknown username", account: null, payload: { username: "unknown-user", password: "wrong-password", portal: "student" } },
      { name: "disabled account", account: user("STUDENT", false), payload: { username: "account-student", password: "valid-password-value", portal: "student" } },
      { name: "wrong portal", account: user("STUDENT"), payload: { username: "account-student", password: "valid-password-value", portal: "staff" } },
      { name: "blocked IP", account: user("ADMIN"), payload: { username: "account-admin", password: "valid-password-value", portal: "staff" }, allowed: "192.0.2.0/24" },
      { name: "blocked pair", account: user("STUDENT"), payload: { username: "account-student", password: "valid-password-value", portal: "student" }, blockedPair: true },
    ];
    const priorAllowlist = env.staffAllowedCidrs;
    const responses: Array<{ name: string; status: number; body: unknown }> = [];
    try {
      for (const testCase of cases) {
        env.staffAllowedCidrs = testCase.allowed;
        if (testCase.blockedPair) {
          for (let i = 0; i < 5; i++) recordLoginFailure("account-student", "STUDENT", "127.0.0.1");
        }
        find.mockResolvedValue(testCase.account as never);
        const res = await request(app).post("/api/auth/login").send(testCase.payload);
        responses.push({ name: testCase.name, status: res.status, body: res.body });
        expect(res.status).toBe(401);
        expect(res.body).toEqual({ error: MESSAGE });
      }
    } finally {
      env.staffAllowedCidrs = priorAllowlist;
    }
    expect(new Set(responses.map((r) => `${r.status}:${JSON.stringify(r.body)}`)).size).toBe(1);
    const blockedAudit = auditCreate.mock.calls.map(([args]) => args).find((args) => args.data.action === "STAFF_LOGIN_BLOCKED_IP");
    expect(blockedAudit?.data).toMatchObject({ action: "STAFF_LOGIN_BLOCKED_IP", details: {}, ipAddress: "127.0.0.1" });
  });
});
