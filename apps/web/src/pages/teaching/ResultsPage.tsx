import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { btnCls, btnGhost, Card, Field, inputCls, Notice, useAction } from "../../lib/ui";

type Adjustment = { id: string; delta: number; reason: string; adjustedBy: string; createdAt: string };
type Student = {
  attemptId: string; attemptNumber: number; studentId: string; fullName: string; username: string; className: string;
  status: "IN_PROGRESS" | "SUBMITTED" | "EXPIRED" | "VOIDED";
  startedAt: string; submittedAt: string | null;
  baseScore: number | null; finalScore: number; totalMarks: number;
  percentage: number; grade: string; remark: string; passed: boolean;
  correctCount: number; wrongCount: number; unansweredCount: number;
  resultReleased: boolean; retakeGranted: boolean; retakeReason: string | null;
  adjustments: Adjustment[];
};
type QuestionStat = {
  questionId: string; text: string; marks: number;
  totalAnswered: number; correctCount: number; wrongCount: number; unansweredCount: number;
  percentCorrect: number;
  mostChosenWrongOption: { id: string; text: string; count: number } | null;
};
type Summary = {
  totalAttempts: number; submittedCount: number;
  averageScore: number; averagePercentage: number;
  highestScore: number; lowestScore: number;
  passRate: number; passedCount: number; failedCount: number;
};
type ResultData = {
  exam: { id: string; title: string; status: string; subject: string; term: string | null; classes: string[]; totalMarks: number; resultRelease: string; durationMinutes: number };
  schoolSettings: { name: string; motto: string | null; address: string | null; hasLogo: boolean; logoVersion: number; passMark: number; gradingScale: unknown[] };
  students: Student[];
  summary: Summary;
  questionStats: QuestionStat[];
};

const fmtSmall = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "short", timeStyle: "short" });

function StatusBadge({ s }: { s: Student }) {
  if (s.status === "IN_PROGRESS") return <span className="rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-800">in progress</span>;
  if (s.status === "EXPIRED") return <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">auto-submitted</span>;
  return <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-800">submitted</span>;
}

function GradeBadge({ passed, grade }: { passed: boolean; grade: string }) {
  return <span className={"rounded px-1.5 py-0.5 text-xs font-semibold " + (passed ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700")}>{grade}</span>;
}

function AdjustModal({ attemptId, examId, student, onDone, onClose }: {
  attemptId: string; examId: string; student: string; onDone: () => void; onClose: () => void;
}) {
  const [delta, setDelta] = useState("0");
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  async function submit() {
    const d = parseFloat(delta);
    if (isNaN(d) || d === 0 || !reason.trim()) return;
    const ok = await run(() => api(`/exams/${examId}/attempts/${attemptId}/adjust`, "POST", { delta: d, reason: reason.trim() }));
    if (ok) onDone();
  }
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4 print:hidden">
      <div className="w-full max-w-sm space-y-4 rounded-lg bg-white p-5 shadow-xl">
        <h3 className="font-semibold">Adjust score for {student}</h3>
        {error && <Notice kind="error">{error}</Notice>}
        <Field label="Score adjustment points">
          <input id="adj-delta" className={inputCls} type="number" step="0.5" value={delta} onChange={(e) => setDelta(e.target.value)} />
        </Field>
        <Field label="Reason (required)">
          <input id="adj-reason" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. marking error on Q3" />
        </Field>
        <div className="flex gap-2">
          <button id="adj-submit" className={btnCls} disabled={busy || !reason.trim() || isNaN(parseFloat(delta)) || parseFloat(delta) === 0} onClick={submit}>{busy ? "Saving..." : "Apply adjustment"}</button>
          <button className="rounded-md border border-slate-300 px-4 py-2 text-sm" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

function RetakeModal({ attemptId, examId, student, onDone, onClose }: {
  attemptId: string; examId: string; student: string; onDone: () => void; onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  async function submit() {
    if (!reason.trim()) return;
    const ok = await run(() => api(`/exams/${examId}/attempts/${attemptId}/void`, "POST", { reason: reason.trim() }));
    if (ok) onDone();
  }
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4 print:hidden">
      <div className="w-full max-w-sm space-y-4 rounded-lg bg-white p-5 shadow-xl">
        <h3 className="font-semibold">Void this attempt and allow a make-up for {student}</h3>
        <p className="text-sm text-slate-600">The attempt and answers stay in the record. The student can start a new numbered sitting.</p>
        {error && <Notice kind="error">{error}</Notice>}
        <Field label="Reason (required)">
          <input id="retake-reason" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. student was ill" />
        </Field>
        <div className="flex gap-2">
          <button id="retake-submit" className={btnCls} disabled={busy || !reason.trim()} onClick={submit}>{busy ? "Saving..." : "Void and allow make-up"}</button>
          <button className="rounded-md border border-slate-300 px-4 py-2 text-sm" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

export default function ResultsPage({ examId, onBack }: { examId: string; onBack: () => void }) {
  const [data, setData] = useState<ResultData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<"students" | "stats" | "print-class" | "print-slip">("students");
  const [adjusting, setAdjusting] = useState<Student | null>(null);
  const [retaking, setRetaking] = useState<Student | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selectedSlipStudent, setSelectedSlipStudent] = useState<string>("");
  const { error: actionError, run } = useAction();

  const load = () =>
    api<ResultData>(`/exams/${examId}/results`)
      .then((d) => {
        setData(d);
        if (d.students.length > 0 && !selectedSlipStudent) {
          setSelectedSlipStudent(d.students[0].studentId);
        }
      })
      .catch((e: Error) => setLoadError(e.message ?? "Failed to load"));

  useEffect(() => { load(); }, [examId]);

  if (loadError) return (
    <div className="space-y-3">
      <button className={btnGhost} onClick={onBack}>Back to exams</button>
      <Notice kind="error">{loadError}</Notice>
    </div>
  );
  if (!data) return <p className="text-slate-500">Loading results...</p>;

  const { exam, students, summary, questionStats, schoolSettings } = data;
  const finished = students.filter((s) => s.status !== "IN_PROGRESS");
  const allReleased = finished.length > 0 && finished.every((s) => s.resultReleased);
  const noneReleased = finished.every((s) => !s.resultReleased);

  const releaseAll = (r: boolean) =>
    run(() => api(`/exams/${examId}/release-results`, "POST", { release: r })).then((ok) => { if (ok) load(); });
  const releaseOne = (s: Student, r: boolean) =>
    run(() => api(`/exams/${examId}/attempts/${s.attemptId}/release`, "POST", { release: r })).then((ok) => { if (ok) load(); });

  const printAllScores = () => {
    setTab("print-class");
    // Wait for the printable sheet to be rendered before opening the browser print dialog.
    window.setTimeout(() => window.print(), 0);
  };

  const tabCls = (a: boolean) =>
    "px-4 py-2 text-sm font-medium border-b-2 " + (a ? "border-emerald-600 text-emerald-700 font-semibold" : "border-transparent text-slate-600 hover:text-slate-900");

  const statItems: [string, string | number, string][] = [
    ["Submitted", summary.submittedCount, ""],
    ["Passed", summary.passedCount, "text-emerald-700"],
    ["Failed", summary.failedCount, "text-red-600"],
    ["Average", summary.averagePercentage + "%", ""],
    ["Highest", summary.highestScore, ""],
    ["Lowest", summary.lowestScore, ""],
  ];

  const slipStudent = students.find((s) => s.studentId === selectedSlipStudent) ?? students[0];

  return (
    <div className="space-y-5">
      {adjusting && (
        <AdjustModal
          attemptId={adjusting.attemptId} examId={examId} student={adjusting.fullName}
          onDone={() => { setAdjusting(null); load(); }} onClose={() => setAdjusting(null)}
        />
      )}
      {retaking && (
        <RetakeModal
          attemptId={retaking.attemptId} examId={examId} student={retaking.fullName}
          onDone={() => { setRetaking(null); load(); }} onClose={() => setRetaking(null)}
        />
      )}

      {/* Screen action header */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <button className={btnGhost} onClick={onBack}>Back to exams</button>
        <div className="flex items-center gap-2">
          <a id="csv-export" href={`/api/exams/${examId}/results/csv`} download className={btnGhost + " inline-flex items-center gap-1"}>Export CSV</a>
          <button onClick={printAllScores} className={btnCls + " inline-flex items-center gap-1"}>Print all exam scores (PDF)</button>
        </div>
      </div>

      {actionError && <Notice kind="error">{actionError}</Notice>}

      {/* Normal non-print summary cards */}
      <div className="space-y-4 print:hidden">
        <Card title={"Results - " + exam.title}>
          <div className="grid gap-1 text-sm text-slate-600 sm:grid-cols-2">
            <p><span className="font-medium">Subject:</span> {exam.subject}</p>
            {exam.term && <p><span className="font-medium">Term:</span> {exam.term}</p>}
            <p><span className="font-medium">Classes:</span> {exam.classes.join(", ") || "-"}</p>
            <p><span className="font-medium">Total marks:</span> {exam.totalMarks} | Pass: {schoolSettings.passMark}%</p>
            <p><span className="font-medium">Release mode:</span> {exam.resultRelease === "IMMEDIATE" ? "Immediate" : "After approval"}</p>
          </div>
        </Card>

        {summary.submittedCount > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-6">
            {statItems.map(([label, value, color]) => (
              <div key={String(label)} className="rounded-lg border border-slate-200 bg-white p-3 text-center">
                <p className={"text-2xl font-bold " + color}>{value}</p>
                <p className="text-xs text-slate-500">{label}</p>
              </div>
            ))}
          </div>
        )}

        {exam.resultRelease === "AFTER_APPROVAL" && finished.length > 0 && (
          <Card title="Result release">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-slate-600">{allReleased ? "All results released." : noneReleased ? "No results released yet." : "Some results released."}</span>
              {!allReleased && <button id="release-all" className={btnCls} onClick={() => releaseAll(true)}>Release all results</button>}
              {!noneReleased && <button id="withdraw-all" className={btnGhost} onClick={() => releaseAll(false)}>Withdraw all</button>}
            </div>
          </Card>
        )}

        <div className="border-b border-slate-200">
          <div className="flex flex-wrap gap-1">
            <button id="tab-students" className={tabCls(tab === "students")} onClick={() => setTab("students")}>Students ({students.length})</button>
            <button id="tab-stats" className={tabCls(tab === "stats")} onClick={() => setTab("stats")}>Question stats</button>
            <button id="tab-print-class" className={tabCls(tab === "print-class")} onClick={() => setTab("print-class")}>Class Result Sheet</button>
            <button id="tab-print-slip" className={tabCls(tab === "print-slip")} onClick={() => setTab("print-slip")}>Student Result Slip</button>
          </div>
        </div>
      </div>

      {/* Tab: Standard Students Table */}
      {tab === "students" && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white print:hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-100 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Student</th><th>Class</th><th>Status</th><th>Score</th><th>%</th><th>Grade</th><th>Released</th><th className="pr-3 text-right">Actions</th></tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <>
                  <tr key={s.attemptId} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => setExpanded(expanded === s.attemptId ? null : s.attemptId)}>
                    <td className="px-3 py-2"><p className="font-medium">{s.fullName}</p><p className="text-xs text-slate-400">{s.username}{s.attemptNumber > 1 ? " - attempt " + s.attemptNumber : ""}</p></td>
                    <td className="py-2">{s.className}</td>
                    <td className="py-2"><StatusBadge s={s} /></td>
                    <td className="py-2 font-mono">{s.status !== "IN_PROGRESS" && s.baseScore != null ? <>{s.finalScore}{s.adjustments.length > 0 && <span className="ml-1 text-xs text-purple-600">(adj)</span>}<span className="text-slate-400"> / {s.totalMarks}</span></> : "-"}</td>
                    <td className="py-2">{s.status !== "IN_PROGRESS" && s.baseScore != null ? s.percentage + "%" : "-"}</td>
                    <td className="py-2">{s.status !== "IN_PROGRESS" && s.baseScore != null ? <GradeBadge passed={s.passed} grade={s.grade} /> : "-"}</td>
                    <td className="py-2">{s.status !== "IN_PROGRESS" ? (s.resultReleased ? <span className="text-emerald-600">Yes</span> : <span className="text-slate-400">No</span>) : "-"}</td>
                    <td className="py-2 pr-3"><div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                      {s.status !== "IN_PROGRESS" && exam.resultRelease === "AFTER_APPROVAL" && <button id={"release-" + s.attemptId} className={btnGhost} onClick={() => releaseOne(s, !s.resultReleased)}>{s.resultReleased ? "Withdraw" : "Release"}</button>}
                      {s.status !== "IN_PROGRESS" && <button id={"adjust-" + s.attemptId} className={btnGhost} onClick={() => setAdjusting(s)}>Adjust</button>}
                      {s.status !== "IN_PROGRESS" && !s.retakeGranted && <button id={"retake-" + s.attemptId} className={btnGhost} onClick={() => setRetaking(s)}>Void and allow make-up</button>}
                      {s.retakeGranted && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-700">make-up allowed</span>}
                    </div></td>
                  </tr>
                  {expanded === s.attemptId && (
                    <tr key={s.attemptId + "-detail"} className="bg-slate-50">
                      <td colSpan={8} className="px-3 py-3 text-xs">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <p className="font-medium text-slate-700 mb-1">Attempt detail</p>
                            {s.startedAt && <p>Started: {fmtSmall(s.startedAt)}</p>}
                            {s.submittedAt && <p>Submitted: {fmtSmall(s.submittedAt)}</p>}
                            {s.baseScore != null && (<><p>Base score: {s.baseScore} / {s.totalMarks}</p><p>Correct: {s.correctCount} Wrong: {s.wrongCount} Unanswered: {s.unansweredCount}</p>{s.adjustments.length > 0 && <p>After adjustments: <strong>{s.finalScore}</strong></p>}</>)}
                            {s.retakeReason && <p className="mt-1 text-amber-700">Make-up reason: {s.retakeReason}</p>}
                          </div>
                          {s.adjustments.length > 0 && (
                            <div>
                              <p className="font-medium text-slate-700 mb-1">Score adjustments</p>
                              {s.adjustments.map((adj) => <p key={adj.id} className={adj.delta >= 0 ? "text-emerald-700" : "text-red-600"}>{adj.delta > 0 ? "+" : ""}{adj.delta} - {adj.reason} <span className="text-slate-400">({adj.adjustedBy}, {fmtSmall(adj.createdAt)})</span></p>)}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              ))}
              {students.length === 0 && <tr><td colSpan={8} className="px-3 py-4 text-slate-500">No attempts yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab: Question Statistics */}
      {tab === "stats" && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white print:hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-100 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="py-2">Question</th>
                <th>Marks</th>
                <th>Correct</th>
                <th>Wrong</th>
                <th>Skipped</th>
                <th>% Correct</th>
                <th className="pr-3">Common Misconception</th>
              </tr>
            </thead>
            <tbody>
              {questionStats.map((q, i) => (
                <tr key={q.questionId} className="border-t border-slate-100">
                  <td className="px-3 py-2 text-slate-400">{i + 1}</td>
                  <td className="py-2 max-w-xs truncate" title={q.text}>{q.text}</td>
                  <td className="py-2">{q.marks}</td>
                  <td className="py-2 text-emerald-700 font-medium">{q.correctCount}</td>
                  <td className="py-2 text-red-600">{q.wrongCount}</td>
                  <td className="py-2 text-slate-500">{q.unansweredCount}</td>
                  <td className="py-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{q.percentCorrect}%</span>
                      <div className="h-1.5 w-16 rounded-full bg-slate-200">
                        <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: q.percentCorrect + "%" }} />
                      </div>
                    </div>
                  </td>
                  <td className="py-2 pr-3 text-xs text-slate-600">
                    {q.mostChosenWrongOption ? (
                      <span className="text-amber-800 bg-amber-50 px-2 py-0.5 rounded">
                        {q.mostChosenWrongOption.text} ({q.mostChosenWrongOption.count})
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {questionStats.length === 0 && <tr><td colSpan={8} className="px-3 py-4 text-slate-500">No data yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab: Printable Class Result Sheet */}
      {tab === "print-class" && (
        <div className="results-print-sheet space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm print:border-none print:shadow-none print:p-0">
            {/* School Header */}
            <div className="text-center border-b-2 border-slate-800 pb-4 mb-4">
              {schoolSettings.hasLogo && <img src={`/api/branding/logo?v=${schoolSettings.logoVersion}`} alt={`${schoolSettings.name} crest`} className="mx-auto mb-2 h-16 w-16 object-contain" />}
              <h2 className="text-xl font-bold uppercase tracking-wider text-slate-900">{schoolSettings.name}</h2>
              {schoolSettings.motto && <p className="text-xs italic text-slate-600 mt-0.5 font-serif">"{schoolSettings.motto}"</p>}
              {schoolSettings.address && <p className="text-xs text-slate-500 mt-0.5">{schoolSettings.address}</p>}
              <div className="mt-3 inline-block bg-slate-100 px-4 py-1 rounded text-sm font-semibold uppercase tracking-wide">
                Official Examination Result Sheet
              </div>
            </div>

            {/* Exam Metadata */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs border border-slate-200 p-3 rounded mb-4 bg-slate-50/50 print:bg-transparent">
              <div><span className="font-semibold text-slate-700">Subject:</span> {exam.subject}</div>
              <div><span className="font-semibold text-slate-700">Exam:</span> {exam.title}</div>
              {exam.term && <div><span className="font-semibold text-slate-700">Session/Term:</span> {exam.term}</div>}
              <div><span className="font-semibold text-slate-700">Classes:</span> {exam.classes.join(", ") || "All"}</div>
              <div><span className="font-semibold text-slate-700">Total Marks:</span> {exam.totalMarks}</div>
              <div><span className="font-semibold text-slate-700">Pass Mark:</span> {schoolSettings.passMark}%</div>
              <div><span className="font-semibold text-slate-700">Date Printed:</span> {new Date().toLocaleDateString()}</div>
              <div><span className="font-semibold text-slate-700">Total Candidates:</span> {students.length}</div>
            </div>

            {/* Students Scores Table */}
            <table className="w-full text-xs border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100 print:bg-slate-200 text-slate-800">
                  <th className="border border-slate-300 px-2 py-1.5 text-center w-8">S/N</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Reg No</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Candidate Name</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Class</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">Score</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">%</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">Grade</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Remark</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">Outcome</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s, idx) => (
                  <tr key={s.attemptId} className="border-b border-slate-200">
                    <td className="border border-slate-300 px-2 py-1 text-center font-mono">{idx + 1}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono">{s.username}</td>
                    <td className="border border-slate-300 px-2 py-1 font-medium">{s.fullName}</td>
                    <td className="border border-slate-300 px-2 py-1">{s.className}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center font-mono font-semibold">
                      {s.status === "IN_PROGRESS" ? "In Progress" : s.finalScore}
                    </td>
                    <td className="border border-slate-300 px-2 py-1 text-center font-mono">
                      {s.status === "IN_PROGRESS" ? "-" : `${s.percentage}%`}
                    </td>
                    <td className="border border-slate-300 px-2 py-1 text-center font-bold">
                      {s.status === "IN_PROGRESS" ? "-" : s.grade}
                    </td>
                    <td className="border border-slate-300 px-2 py-1">
                      {s.status === "IN_PROGRESS" ? "Incomplete" : s.remark}
                    </td>
                    <td className="border border-slate-300 px-2 py-1 text-center font-semibold">
                      {s.status === "IN_PROGRESS" ? "-" : s.passed ? "PASS" : "FAIL"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Performance Summary & Signatures */}
            <div className="mt-6 grid grid-cols-2 gap-4 text-xs">
              <div className="border border-slate-200 p-3 rounded">
                <h4 className="font-bold text-slate-800 mb-1 uppercase tracking-wide">Class Performance Summary</h4>
                <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-600">
                  <div>Candidates Examined: <strong className="text-slate-800">{summary.submittedCount}</strong></div>
                  <div>Pass Rate: <strong className="text-emerald-700">{summary.passRate}%</strong></div>
                  <div>Total Passed: <strong className="text-emerald-700">{summary.passedCount}</strong></div>
                  <div>Total Failed: <strong className="text-red-600">{summary.failedCount}</strong></div>
                  <div>Class Average: <strong className="text-slate-800">{summary.averagePercentage}%</strong></div>
                  <div>Highest Score: <strong className="text-slate-800">{summary.highestScore}</strong></div>
                </div>
              </div>

              <div className="flex flex-col justify-between border border-slate-200 p-3 rounded">
                <div className="grid grid-cols-2 gap-4 pt-6">
                  <div className="text-center">
                    <div className="border-b border-slate-400 pb-1 mb-1"></div>
                    <span className="text-[10px] uppercase font-semibold text-slate-600">Subject Teacher's Signature</span>
                  </div>
                  <div className="text-center">
                    <div className="border-b border-slate-400 pb-1 mb-1"></div>
                    <span className="text-[10px] uppercase font-semibold text-slate-600">Principal / Exam Officer</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Individual Student Result Slip */}
      {tab === "print-slip" && slipStudent && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 print:hidden bg-slate-50 p-3 rounded-lg border border-slate-200">
            <span className="text-xs font-semibold text-slate-700">Select Student:</span>
            <select
              className={inputCls + " max-w-xs text-xs"}
              value={selectedSlipStudent}
              onChange={(e) => setSelectedSlipStudent(e.target.value)}
            >
              {students.map((s) => (
                <option key={s.studentId} value={s.studentId}>{s.fullName} ({s.username}) - {s.className}</option>
              ))}
            </select>
            <button onClick={() => window.print()} className={btnCls + " text-xs ml-auto"}>Print Student Slip</button>
          </div>

          <div className="max-w-xl mx-auto rounded-xl border border-slate-300 bg-white p-6 shadow-sm print:border-none print:shadow-none print:p-0">
            {/* Slip Header */}
            <div className="text-center border-b-2 border-slate-800 pb-3 mb-4">
              {schoolSettings.hasLogo && <img src={`/api/branding/logo?v=${schoolSettings.logoVersion}`} alt={`${schoolSettings.name} crest`} className="mx-auto mb-2 h-14 w-14 object-contain" />}
              <h2 className="text-lg font-bold uppercase tracking-wider text-slate-900">{schoolSettings.name}</h2>
              {schoolSettings.motto && <p className="text-xs italic text-slate-600 font-serif">"{schoolSettings.motto}"</p>}
              {schoolSettings.address && <p className="text-[11px] text-slate-500">{schoolSettings.address}</p>}
              <div className="mt-2 inline-block bg-slate-100 px-3 py-0.5 rounded text-xs font-semibold uppercase">
                Student CBT Examination Slip
              </div>
            </div>

            {/* Student Bio */}
            <div className="border border-slate-200 rounded p-3 mb-4 bg-slate-50/50 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div><span className="text-slate-500 font-medium">Student Name:</span> <strong className="text-slate-800">{slipStudent.fullName}</strong></div>
                <div><span className="text-slate-500 font-medium">Reg No:</span> <strong className="font-mono text-slate-800">{slipStudent.username}</strong></div>
                <div><span className="text-slate-500 font-medium">Class:</span> <strong className="text-slate-800">{slipStudent.className}</strong></div>
                <div><span className="text-slate-500 font-medium">Subject:</span> <strong className="text-slate-800">{exam.subject}</strong></div>
                <div><span className="text-slate-500 font-medium">Examination:</span> <strong className="text-slate-800">{exam.title}</strong></div>
                {exam.term && <div><span className="text-slate-500 font-medium">Academic Term:</span> <strong className="text-slate-800">{exam.term}</strong></div>}
              </div>
            </div>

            {/* Score Breakdown Table */}
            <table className="w-full text-xs border-collapse border border-slate-300 mb-4">
              <tbody>
                <tr className="border-b border-slate-200">
                  <td className="px-3 py-2 bg-slate-50 font-medium text-slate-600">Marks Obtained</td>
                  <td className="px-3 py-2 font-mono font-bold text-sm text-slate-900">{slipStudent.finalScore} / {slipStudent.totalMarks}</td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="px-3 py-2 bg-slate-50 font-medium text-slate-600">Percentage Score</td>
                  <td className="px-3 py-2 font-mono font-bold text-sm text-slate-900">{slipStudent.percentage}%</td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="px-3 py-2 bg-slate-50 font-medium text-slate-600">Letter Grade</td>
                  <td className="px-3 py-2 font-bold text-emerald-800 text-sm">{slipStudent.grade}</td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="px-3 py-2 bg-slate-50 font-medium text-slate-600">Remarks</td>
                  <td className="px-3 py-2 font-medium">{slipStudent.remark}</td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="px-3 py-2 bg-slate-50 font-medium text-slate-600">Pass / Fail Status</td>
                  <td className={"px-3 py-2 font-bold " + (slipStudent.passed ? "text-emerald-700" : "text-red-600")}>
                    {slipStudent.passed ? "PASSED" : "FAILED (Below Pass Mark: " + schoolSettings.passMark + "%)"}
                  </td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="px-3 py-2 bg-slate-50 font-medium text-slate-600">Question Analysis</td>
                  <td className="px-3 py-2 text-slate-700">
                    Correct: <strong>{slipStudent.correctCount}</strong> | Wrong: <strong>{slipStudent.wrongCount}</strong> | Unanswered: <strong>{slipStudent.unansweredCount}</strong>
                  </td>
                </tr>
                {slipStudent.adjustments.length > 0 && (
                  <tr>
                    <td className="px-3 py-2 bg-slate-50 font-medium text-purple-700">Audit Adjustments</td>
                    <td className="px-3 py-2 text-xs text-purple-900">
                      {slipStudent.adjustments.map((a) => (
                        <div key={a.id}>{a.delta > 0 ? "+" : ""}{a.delta} pts ({a.reason}) by {a.adjustedBy}</div>
                      ))}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {/* Slip Footer Sign-off */}
            <div className="pt-6 border-t border-slate-200 flex justify-between items-end text-[10px] text-slate-500">
              <div>Generated: {new Date().toLocaleString()}</div>
              <div className="text-center">
                <div className="w-36 border-b border-slate-400 mb-1"></div>
                <span>School Stamp / Signature</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
