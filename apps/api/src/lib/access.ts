import { prisma } from "./db.js";

type Actor = { id: string; role: "ADMIN" | "TEACHER" | "STUDENT" };

/** Admins may teach anything; teachers only the class/subject pairs assigned to them. */
export async function teachingScope(user: Actor) {
  if (user.role === "ADMIN") return { all: true as const };
  const rows = await prisma.teacherAssignment.findMany({
    where: { teacherId: user.id },
    select: { classId: true, subjectId: true },
  });
  return {
    all: false as const,
    subjectIds: new Set(rows.map((r) => r.subjectId)),
    pairs: new Set(rows.map((r) => `${r.classId}:${r.subjectId}`)),
    rows,
  };
}

export async function canUseSubject(user: Actor, subjectId: string) {
  const scope = await teachingScope(user);
  return scope.all || scope.subjectIds.has(subjectId);
}

/** Returns the class ids the actor may NOT assign this subject's exam to. */
export async function forbiddenClasses(user: Actor, subjectId: string, classIds: string[]) {
  const scope = await teachingScope(user);
  if (scope.all) return [];
  return classIds.filter((c) => !scope.pairs.has(`${c}:${subjectId}`));
}

export function randomShuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
