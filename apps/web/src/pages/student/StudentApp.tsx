import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { btnCls, Card, Notice, useAction } from "../../lib/ui";
import ExamRunner from "./ExamRunner";
import ExamHelpModal from "./ExamHelpModal";

type ExamItem = {
  id: string;
  title: string;
  kind?: "CA" | "EXAM";
  weightMarks?: number;
  calculator?: "NONE" | "BASIC" | "SCIENTIFIC";
  subject: string;
  instructions: string | null;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  questionCount: number;
  totalMarks: number;
  phase: "upcoming" | "open" | "ended";
  canStart: boolean;
  rules: { allowBacktrack: boolean; allowUnanswered: boolean; allowResume: boolean; negativeMarking: boolean };
  attempt: { id: string; status: string; paperCode?: string | null } | null;
};

const fmt = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

export default function StudentApp() {
  const [exams, setExams] = useState<ExamItem[] | null>(null);
  const [notEnrolled, setNotEnrolled] = useState(false);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<ExamItem | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const { busy, error, run } = useAction();
  const timer = useRef<number>();

  const load = () =>
    api<{ exams: ExamItem[]; notEnrolled?: boolean }>("/student/exams")
      .then((r) => {
        setExams(r.exams);
        setNotEnrolled(!!r.notEnrolled);
      })
      .catch(() => {});

  useEffect(() => {
    load();
    timer.current = window.setInterval(load, 30_000);
    return () => clearInterval(timer.current);
  }, []);

  async function begin(e: ExamItem) {
    const r = await run(() => api<{ attemptId: string }>(`/student/exams/${e.id}/start`, "POST"));
    if (r) {
      setReviewing(null);
      setAttemptId(r.attemptId);
    }
  }

  if (attemptId) {
    return <ExamRunner attemptId={attemptId} onExit={() => { setAttemptId(null); load(); }} />;
  }

  if (reviewing) {
    const e = reviewing;
    return (
      <Card
        title={
          <div className="flex items-center gap-2">
            <span className={`rounded px-2 py-0.5 text-xs font-bold ${e.kind === "CA" ? "bg-amber-100 text-amber-800" : "bg-purple-100 text-purple-800"}`}>
              {e.kind === "CA" ? "Continuous Assessment" : "Final Examination"}
            </span>
            <span className="font-bold text-slate-800">{e.title}</span>
          </div>
        }
      >
        <div className="space-y-4 text-sm">
          <div className="rounded-xl bg-slate-50 p-4 border border-slate-100 grid gap-2 sm:grid-cols-2 text-xs">
            <p><strong>Subject:</strong> {e.subject}</p>
            <p><strong>Weight in Term Total:</strong> {e.weightMarks ?? (e.kind === "CA" ? 20 : 60)}%</p>
            <p><strong>Total Questions:</strong> {e.questionCount} ({e.totalMarks} marks)</p>
            <p><strong>Time Allowed:</strong> {e.durationMinutes} minutes</p>
            {e.calculator && e.calculator !== "NONE" && (
              <p className="sm:col-span-2 text-emerald-800 font-semibold">
                🔢 Built-in {e.calculator.toLowerCase()} calculator will be provided on screen.
              </p>
            )}
          </div>

          {e.instructions && (
            <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700">
              <span className="font-bold block mb-1 text-slate-800">Exam Instructions:</span>
              <p className="whitespace-pre-wrap">{e.instructions}</p>
            </div>
          )}

          <div className="rounded-xl bg-emerald-50/70 border border-emerald-100 p-4 text-xs text-slate-700 space-y-1.5">
            <span className="font-bold text-emerald-900 block mb-1">What to expect:</span>
            <ul className="list-disc space-y-1 pl-4">
              <li>The timer starts immediately when you tap 'Begin' and cannot be paused.</li>
              <li>Your answers are saved automatically as you make your choices.</li>
              <li>{e.rules.allowBacktrack ? "You can go back to review and change earlier answers." : "Backtracking is disabled for this test."}</li>
              <li>{e.rules.allowUnanswered ? "You may submit with unanswered questions." : "You must answer all multiple-choice questions before submitting."}</li>
              {e.rules.negativeMarking && <li className="text-amber-800 font-medium">Wrong answers lose marks.</li>}
              <li>If you have essay questions, a 5-character Paper Code will be shown. Write it on your paper.</li>
              <li>When time is up, your answers are submitted automatically by the server.</li>
            </ul>
          </div>

          {error && <Notice kind="error">{error}</Notice>}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button className={`${btnCls} min-h-[44px] px-6 text-base font-bold`} disabled={busy} onClick={() => begin(e)}>
              {e.attempt ? "Continue examination" : "Begin examination"}
            </button>
            <button className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]" onClick={() => setReviewing(null)}>
              ← Back to list
            </button>
          </div>
        </div>
      </Card>
    );
  }

  if (!exams) return <p className="text-slate-500 text-center py-10">Loading your assessments…</p>;

  const caExams = exams.filter((e) => e.kind === "CA");
  const finalExams = exams.filter((e) => e.kind !== "CA");

  const renderExamRow = (e: ExamItem) => (
    <li key={e.id} className="flex flex-wrap items-center justify-between gap-4 py-3.5">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className={`rounded px-2 py-0.5 text-xs font-bold ${e.kind === "CA" ? "bg-amber-100 text-amber-800" : "bg-purple-100 text-purple-800"}`}>
            {e.kind === "CA" ? "CA" : "Exam"}
          </span>
          <span className="font-bold text-slate-800 text-base">{e.title}</span>
        </div>
        <p className="text-xs text-slate-500">
          {e.subject} · {e.durationMinutes} mins · {e.questionCount} questions ({e.totalMarks} marks) · Weight: {e.weightMarks ?? (e.kind === "CA" ? 20 : 60)}%
        </p>
        <p className="text-[11px] text-slate-400">
          Window: {fmt(e.startAt)} – {fmt(e.endAt)}
        </p>
      </div>

      <div className="text-sm">
        {e.attempt && e.attempt.status !== "IN_PROGRESS" ? (
          <button
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
            onClick={() => setAttemptId(e.attempt!.id)}
          >
            View result
          </button>
        ) : e.canStart ? (
          <button
            className={`${btnCls} min-h-[44px] px-5 font-bold`}
            onClick={() => setReviewing(e)}
          >
            {e.attempt ? "Continue" : "Start now →"}
          </button>
        ) : e.phase === "upcoming" ? (
          <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-500">
            Opens {fmt(e.startAt)}
          </span>
        ) : (
          <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400">
            Closed
          </span>
        )}
      </div>
    </li>
  );

  return (
    <div className="space-y-6">
      {showHelp && <ExamHelpModal onClose={() => setShowHelp(false)} />}

      {/* Student Welcome Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-emerald-800 to-emerald-950 p-5 text-white shadow-md">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">Student Examination Center</h2>
          <p className="text-xs text-emerald-200 mt-0.5">
            Select a Continuous Assessment (CA) or Examination below to take your test.
          </p>
        </div>
        <button
          onClick={() => setShowHelp(true)}
          className="rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/20 backdrop-blur transition border border-white/20 min-h-[40px]"
        >
          ❓ How to take your exam (Guide)
        </button>
      </div>

      {notEnrolled && (
        <Notice kind="error">
          You are not enrolled in a class for the current academic session. Please ask your teacher to assign you to a class.
        </Notice>
      )}
      {error && <Notice kind="error">{error}</Notice>}

      {/* Continuous Assessments Section */}
      <Card title="Continuous Assessments (CA)">
        <ul className="divide-y divide-slate-100">
          {caExams.map(renderExamRow)}
          {caExams.length === 0 && (
            <li className="py-4 text-center text-xs text-slate-500">
              No Continuous Assessments currently scheduled for your class.
            </li>
          )}
        </ul>
      </Card>

      {/* Final Examinations Section */}
      <Card title="Examinations">
        <ul className="divide-y divide-slate-100">
          {finalExams.map(renderExamRow)}
          {finalExams.length === 0 && (
            <li className="py-4 text-center text-xs text-slate-500">
              No examinations currently scheduled for your class.
            </li>
          )}
        </ul>
      </Card>
    </div>
  );
}
