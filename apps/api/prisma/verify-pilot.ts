/**
 * Audits the most recent pilot exam after a load test:
 *   npm run pilot:verify            (latest "PILOT" exam)
 *   npm run pilot:verify -- --exam <id>
 *
 * Checks that every confirmed answer is stored exactly as the load test sent it (including answers that
 * were changed, duplicated or arrived out of order), that stored scores equal a fresh recalculation, and
 * that no attempt is left unfinished. Exit code 1 if anything fails.
 */
import { PrismaClient } from "@prisma/client";
import { markAttempt } from "../src/lib/marking.js";
import { assertTestDatabase, loadTestDatabaseConfig } from "../src/lib/test-database.js";

loadTestDatabaseConfig();
assertTestDatabase();

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const examArg = args.indexOf("--exam") >= 0 ? args[args.indexOf("--exam") + 1] : undefined;

type Row = { name: string; ok: boolean; detail: string };
const rows: Row[] = [];
const check = (name: string, ok: boolean, detail = "") => rows.push({ name, ok, detail });

async function main() {
  const exam = examArg
    ? await prisma.exam.findUnique({ where: { id: examArg } })
    : await prisma.exam.findFirst({ where: { title: { startsWith: "PILOT" } }, orderBy: { createdAt: "desc" } });
  if (!exam) throw new Error("No pilot exam found. Run npm run pilot:seed first.");

  const eqs = await prisma.examQuestion.findMany({ where: { examId: exam.id } });
  const attempts = await prisma.attempt.findMany({
    where: { examId: exam.id },
    include: { answers: true, student: { select: { username: true } } },
  });
  console.log(`Auditing: ${exam.title}  (${attempts.length} attempts, ${eqs.length} questions)\n`);

  const byStatus = (s: string) => attempts.filter((a) => a.status === s).length;
  check("At least one attempt exists", attempts.length > 0, `${attempts.length} attempts`);
  check("No attempt left in progress", byStatus("IN_PROGRESS") === 0, `${byStatus("IN_PROGRESS")} in progress`);
  console.log(`Status: ${byStatus("SUBMITTED")} submitted, ${byStatus("EXPIRED")} auto-submitted at the deadline, ${byStatus("IN_PROGRESS")} in progress\n`);

  const qMarks = eqs.map((eq) => {
    const snap = eq.snapshot as any;
    return {
      id: eq.id,
      type: (snap?.type || "MCQ") as "MCQ" | "ESSAY",
      marks: eq.marks,
      options: ((snap?.options || []) as any[]).map((o) => ({ id: o.id, isCorrect: o.isCorrect })),
    };
  });

  let answerMismatch = 0, missingAnswers = 0, scoreMismatch = 0, unmarked = 0, lateSubmits = 0, answersChecked = 0;
  const details: string[] = [];

  for (const a of attempts) {
    const order = a.questionOrder as unknown as { eq: string; opts: string[] }[];
    const vu = /^pilot(\d+)$/.exec(a.student.username)?.[1];
    const stored: Record<string, string | null> = {};
    for (const ans of a.answers) stored[ans.examQuestionId] = ans.selectedOptionId;

    // The load test's final answer for question #qi is option index (vu + qi) mod n of the order the
    // student saw. Anything else in the database means a confirmed save was lost or reordered.
    if (vu !== undefined) {
      order.forEach((o, qi) => {
        if (!o.opts || o.opts.length === 0) return; // skip essay questions written on paper
        const expected = o.opts[(Number(vu) + qi) % o.opts.length];
        if (!(o.eq in stored)) {
          if (a.status === "SUBMITTED") { missingAnswers++; details.push(`${a.student.username}: question ${qi + 1} has no saved answer`); }
          return;
        }
        answersChecked++;
        if (stored[o.eq] !== expected) { answerMismatch++; details.push(`${a.student.username}: question ${qi + 1} stored a different option than the last acknowledged save`); }
      });
    }

    if (a.score == null) { unmarked++; continue; }
    const r = markAttempt(qMarks, stored, { enabled: exam.negativeMarking, fraction: exam.negativeMarkFraction });
    const expectedScore = r.objectiveScore + (a.essayScore || 0);
    if (expectedScore !== a.score || r.correct !== a.correctCount || r.wrong !== a.wrongCount || r.unanswered !== a.unansweredCount) {
      scoreMismatch++;
      details.push(`${a.student.username}: stored ${a.score} (${a.correctCount}/${a.wrongCount}/${a.unansweredCount}) but recalculated ${expectedScore} (${r.correct}/${r.wrong}/${r.unanswered})`);
    }
    if (a.status === "SUBMITTED" && a.submittedAt && a.submittedAt.getTime() > a.deadlineAt.getTime() + 5000) lateSubmits++;
  }

  check("Every saved answer matches the last acknowledged save", answerMismatch === 0, `${answersChecked} answers checked, ${answerMismatch} wrong`);
  check("Every submitted attempt has an answer for every question", missingAnswers === 0, `${missingAnswers} missing`);
  check("Every finished attempt has a score", unmarked === 0, `${unmarked} unmarked`);
  check("Stored scores equal a fresh recalculation", scoreMismatch === 0, `${scoreMismatch} differ`);
  check("No submission accepted after deadline + grace", lateSubmits === 0, `${lateSubmits} late`);

  for (const r of rows) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? "  — " + r.detail : ""}`);
  if (details.length) console.log("\nFirst problems:\n  " + details.slice(0, 10).join("\n  "));
  const failed = rows.filter((r) => !r.ok).length;
  console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed");
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
