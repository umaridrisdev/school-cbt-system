import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";
import { prisma } from "./lib/db.js";

const app = createApp();
const admin = { id: "admin-test", username: "admin.test", fullName: "Admin Test", role: "ADMIN", active: true, mustChangePassword: false };
const teacher = { ...admin, id: "teacher-test", username: "teacher.test", role: "TEACHER" };
const studentUser = { ...admin, id: "student-test", username: "student.test", role: "STUDENT" };
const classId = "4dc26788-42e9-4051-bc15-34b8a2dbd928";
const studentId = "a6530662-061d-485b-a3b8-1b553bdc3e99";
const signedIn = { "Cookie": "cbt_session=test-session-token" };

function asUser(user: typeof admin) {
  vi.spyOn(prisma.session, "findUnique").mockResolvedValue({ id: "session-test", expiresAt: new Date(Date.now() + 60_000), user } as never);
}
function rawSettings(studentsMustChoosePassword = false, teachersCanResetStudentPasswords = false) {
  vi.spyOn(prisma, "$queryRaw").mockResolvedValue([{ studentsMustChoosePassword, teachersCanResetStudentPasswords }] as never);
}

describe("student login management", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("refuses student access and refuses teacher access while the school setting is off", async () => {
    asUser(studentUser);
    expect((await request(app).get("/api/people/students").set(signedIn)).status).toBe(403);
    vi.restoreAllMocks();
    asUser(teacher); rawSettings(false, false);
    const response = await request(app).get("/api/people/students").set(signedIn);
    expect(response.status).toBe(403);
    expect(response.body.error).toContain("disabled");
  });

  it("limits teacher login issuance to a student in an assigned class when enabled", async () => {
    asUser(teacher); rawSettings(false, true);
    vi.spyOn(prisma.user, "findUniqueOrThrow").mockResolvedValue({ id: studentId, role: "STUDENT", fullName: "Ada Example", username: "ada.example", enrollments: [] } as never);
    vi.spyOn(prisma.teacherAssignment, "findMany").mockResolvedValue([{ classId }] as never);
    vi.spyOn(prisma.academicSession, "findFirst").mockResolvedValue({ id: "session-current" } as never);
    vi.spyOn(prisma.enrollment, "findMany").mockResolvedValue([] as never);
    const denied = await request(app).post(`/api/people/students/${studentId}/give-login`).set(signedIn);
    expect(denied.status, JSON.stringify(denied.body)).toBe(403);
    vi.restoreAllMocks();
    asUser(teacher); rawSettings(false, true);
    vi.spyOn(prisma.user, "findUniqueOrThrow").mockResolvedValue({ id: studentId, role: "STUDENT", fullName: "Ada Example", username: "ada.example", enrollments: [] } as never);
    vi.spyOn(prisma.teacherAssignment, "findMany").mockResolvedValue([{ classId }] as never);
    vi.spyOn(prisma.academicSession, "findFirst").mockResolvedValue({ id: "session-current" } as never);
    vi.spyOn(prisma.enrollment, "findMany").mockResolvedValue([{ classId }] as never);
    vi.spyOn(prisma.user, "update").mockResolvedValue({} as never);
    vi.spyOn(prisma.session, "deleteMany").mockResolvedValue({ count: 1 } as never);
    vi.spyOn(prisma.auditLog, "create").mockResolvedValue({} as never);
    vi.spyOn(prisma, "$transaction").mockImplementation(async (operation: any) => typeof operation === "function" ? operation(prisma) : Promise.all(operation));
    const allowed = await request(app).post(`/api/people/students/${studentId}/give-login`).set(signedIn);
    expect(allowed.status).toBe(200);
  });

  it("searches partial names and usernames case-insensitively within the selected class", async () => {
    asUser(admin); rawSettings();
    vi.spyOn(prisma.academicSession, "findFirst").mockResolvedValue({ id: "session-current" } as never);
    const find = vi.spyOn(prisma.user, "findMany").mockResolvedValue([{ id: studentId, fullName: "Ada Example", username: "ab/12-3.4", active: true, lastLoginAt: null, enrollments: [{ class: { id: classId, name: "JSS 1A" } }] }] as never);
    const response = await request(app).get(`/api/people/students?q=ADA&classId=${classId}`).set(signedIn);
    expect(response.status).toBe(200);
    expect(response.body[0]).toMatchObject({ fullName: "Ada Example", username: "ab/12-3.4", class: { id: classId }, lastLoginAt: null });
    expect(find.mock.calls[0][0]?.where).toMatchObject({ role: "STUDENT", OR: [{ fullName: { contains: "ADA", mode: "insensitive" } }, { username: { contains: "ADA", mode: "insensitive" } }], enrollments: { some: { academicSessionId: "session-current", classId } } });
  });

  it("returns a new password once, hashes it, ends other sessions, and audits without the password", async () => {
    asUser(admin); rawSettings(false, false);
    vi.spyOn(prisma.user, "findUniqueOrThrow").mockResolvedValue({ id: studentId, role: "STUDENT", fullName: "Ada Example", username: "ada.example", enrollments: [] } as never);
    const update = vi.spyOn(prisma.user, "update").mockResolvedValue({} as never);
    const endSessions = vi.spyOn(prisma.session, "deleteMany").mockResolvedValue({ count: 2 } as never);
    const audit = vi.spyOn(prisma.auditLog, "create").mockResolvedValue({} as never);
    vi.spyOn(prisma, "$transaction").mockImplementation(async (operation: any) => typeof operation === "function" ? operation(prisma) : Promise.all(operation));
    const response = await request(app).post(`/api/people/students/${studentId}/give-login`).set(signedIn);
    expect(response.status).toBe(200);
    expect(response.body.temporaryPassword).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{6}$/);
    expect(update.mock.calls[0][0]?.data.passwordHash).toMatch(/^scrypt\$/);
    expect(endSessions).toHaveBeenCalledWith({ where: { userId: studentId } });
    const auditData = audit.mock.calls[0][0].data;
    expect(JSON.stringify(auditData)).not.toContain(response.body.temporaryPassword);
    expect(auditData).toMatchObject({ action: "STUDENT_LOGIN_ISSUED", actorId: admin.id, entityId: studentId });
  });

  it("imports generated logins from admission numbers and normalized names without storing plaintext", async () => {
    asUser(admin); rawSettings(false, false);
    vi.spyOn(prisma.academicSession, "findFirst").mockResolvedValue({ id: "session-current" } as never);
    vi.spyOn(prisma.class, "findUniqueOrThrow").mockResolvedValue({ id: classId } as never);
    vi.spyOn(prisma.user, "findMany").mockResolvedValue([] as never);
    const creates = vi.spyOn(prisma.user, "create").mockResolvedValue({ id: "new-student", username: "generated", fullName: "Generated Student", role: "STUDENT" } as never);
    vi.spyOn(prisma.enrollment, "create").mockResolvedValue({} as never);
    const audit = vi.spyOn(prisma.auditLog, "create").mockResolvedValue({} as never);
    const response = await request(app).post("/api/users/import-students").set(signedIn).send({ classId, csv: "fullName,admissionNumber\nÉlodie O'Connor,AB/12-3.4\nAda Lovelace,\nAda Lovelace," });
    expect(response.status).toBe(200);
    expect(response.body.created.map((row: any) => row.username)).toEqual(["ab/12-3.4", "ada.lovelace", "ada.lovelace2"]);
    expect(response.body.created.every((row: any) => /^[abcdefghjkmnpqrstuvwxyz23456789]{6}$/.test(row.temporaryPassword))).toBe(true);
    for (const [args] of creates.mock.calls) {
      expect(args.data.passwordHash).toMatch(/^scrypt\$/);
      expect(args.data.mustChangePassword).toBe(false);
      expect(response.body.created.some((row: any) => row.temporaryPassword === args.data.passwordHash)).toBe(false);
    }
    expect(JSON.stringify(audit.mock.calls)).not.toMatch(/temporaryPassword|passwordHash/);
  });

  it("honors the first-sign-in setting for students and still requires it for staff", async () => {
    asUser(admin); rawSettings(true, false);
    vi.spyOn(prisma.academicSession, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.user, "findMany").mockResolvedValue([] as never);
    const create = vi.spyOn(prisma.user, "create").mockImplementation((async (args: any) => ({ id: "created-account", ...args.data })) as never);
    vi.spyOn(prisma.auditLog, "create").mockResolvedValue({} as never);
    vi.spyOn(prisma, "$transaction").mockImplementation(async (operation: any) => typeof operation === "function" ? operation(prisma) : Promise.all(operation));
    const student = await request(app).post("/api/users").set(signedIn).send({ fullName: "Nora Student", role: "STUDENT" });
    expect(student.status).toBe(201);
    expect(student.body.user.username).toBe("nora.student");
    expect(student.body.user.mustChangePassword).toBe(true);
    expect(create.mock.calls[0][0].data.passwordHash).toMatch(/^scrypt\$/);
    vi.restoreAllMocks();
    asUser(admin); rawSettings(false, false);
    vi.spyOn(prisma.academicSession, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.user, "findMany").mockResolvedValue([] as never);
    const staffCreate = vi.spyOn(prisma.user, "create").mockImplementation((async (args: any) => ({ id: "created-staff", ...args.data })) as never);
    vi.spyOn(prisma.auditLog, "create").mockResolvedValue({} as never);
    vi.spyOn(prisma, "$transaction").mockImplementation(async (operation: any) => typeof operation === "function" ? operation(prisma) : Promise.all(operation));
    const staff = await request(app).post("/api/users").set(signedIn).send({ fullName: "Staff Member", username: "staff.member", role: "TEACHER" });
    expect(staff.status).toBe(201);
    expect(staff.body.user.mustChangePassword).toBe(true);
    expect(staffCreate.mock.calls[0][0].data.passwordHash).toMatch(/^scrypt\$/);
  });

  it("saves the student login settings as administrator-controlled school settings", async () => {
    asUser(admin);
    const save = vi.spyOn(prisma.schoolSettings, "upsert").mockResolvedValue({ id: 1, name: "Test Academy" } as never);
    const rawSave = vi.spyOn(prisma, "$executeRaw").mockResolvedValue(1);
    vi.spyOn(prisma.auditLog, "create").mockResolvedValue({} as never);
    const response = await request(app).put("/api/school/settings").set(signedIn).send({
      name: "Test Academy", passMark: 40, gradingScale: [{ grade: "A", min: 70, remark: "Excellent" }],
      studentsMustChoosePassword: true, teachersCanResetStudentPasswords: true,
    });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ studentsMustChoosePassword: true, teachersCanResetStudentPasswords: true });
    expect(save).toHaveBeenCalledTimes(1);
    expect(rawSave).toHaveBeenCalledTimes(1);
  });

  it("refuses whole-class reset while an assessment is in progress", async () => {
    asUser(admin);
    vi.spyOn(prisma.academicSession, "findFirst").mockResolvedValue({ id: "session-current" } as never);
    vi.spyOn(prisma.user, "findMany").mockResolvedValue([] as never);
    vi.spyOn(prisma.attempt, "count").mockResolvedValue(1);
    const response = await request(app).post(`/api/people/classes/${classId}/reset-logins`).set(signedIn);
    expect(response.status).toBe(409);
    expect(response.body.error).toContain("assessment is in progress");
  });

  it("resets a whole class, ends their sessions, and audits no passwords", async () => {
    asUser(admin); rawSettings(false, false);
    vi.spyOn(prisma.academicSession, "findFirst").mockResolvedValue({ id: "session-current" } as never);
    const students = [{ id: studentId, fullName: "Ada Example", username: "ada.example" }, { id: "another-student", fullName: "Nora Student", username: "nora.student" }];
    vi.spyOn(prisma.user, "findMany").mockResolvedValue(students as never);
    vi.spyOn(prisma.attempt, "count").mockResolvedValue(0);
    vi.spyOn(prisma.class, "findUniqueOrThrow").mockResolvedValue({ name: "JSS 1A" } as never);
    const update = vi.spyOn(prisma.user, "update").mockResolvedValue({} as never);
    const sessions = vi.spyOn(prisma.session, "deleteMany").mockResolvedValue({ count: 2 } as never);
    const audit = vi.spyOn(prisma.auditLog, "create").mockResolvedValue({} as never);
    vi.spyOn(prisma, "$transaction").mockImplementation(async (operation: any) => typeof operation === "function" ? operation(prisma) : Promise.all(operation));
    const response = await request(app).post(`/api/people/classes/${classId}/reset-logins`).set(signedIn);
    expect(response.status).toBe(200);
    expect(response.body.created).toHaveLength(2);
    expect(response.body.created.every((row: any) => /^[abcdefghjkmnpqrstuvwxyz23456789]{6}$/.test(row.temporaryPassword))).toBe(true);
    expect(update).toHaveBeenCalledTimes(2);
    expect(sessions).toHaveBeenCalledWith({ where: { userId: { in: students.map(s => s.id) } } });
    expect(JSON.stringify(audit.mock.calls)).not.toMatch(/temporaryPassword|passwordHash/);
    expect(audit.mock.calls[0][0].data).toMatchObject({ action: "CLASS_STUDENT_LOGINS_RESET", actorId: admin.id, entityId: classId, details: { studentCount: 2 } });
  });
});
