import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { btnCls, btnGhost, Card, Field, inputCls, Notice, useAction } from "../../lib/ui";
import { checkAssessmentOverlap, type ExamKind, type CalculatorType } from "@cbt/shared";
import ResultsPage from "./ResultsPage";
import EssayMarkingPage from "./EssayMarkingPage";

type Options = {
  subjects: { id: string; name: string }[];
  classes: { id: string; name: string }[];
  pairs: { classId: string; subjectId: string }[] | null;
  terms: { id: string; name: string; isCurrent: boolean }[];
};

const toLocal = (iso: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const fromLocal = (v: string) => new Date(v).toISOString();
const fmt = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

const statusBadge: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  PUBLISHED: "bg-emerald-100 text-emerald-800",
  CLOSED: "bg-amber-100 text-amber-800",
};

export default function ExamsTab() {
  const [exams, setExams] = useState<any[]>([]);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [viewingResults, setViewingResults] = useState<string | null>(null);
  const [viewingEssays, setViewingEssays] = useState<string | null>(null);

  const load = () => api("/exams").then(setExams);
  useEffect(() => {
    load();
  }, []);

  if (viewingResults) {
    return <ResultsPage examId={viewingResults} onBack={() => { setViewingResults(null); load(); }} />;
  }
  if (viewingEssays) {
    return <EssayMarkingPage examId={viewingEssays} onBack={() => { setViewingEssays(null); load(); }} />;
  }
  if (editing) {
    return <ExamEditor id={editing === "new" ? null : editing} existingExams={exams} onBack={() => { setEditing(null); load(); }} />;
  }

  return (
    <Card title="Examinations & Continuous Assessments" action={<button className={btnCls} onClick={() => setEditing("new")}>New assessment</button>}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1">Type</th>
              <th>Title</th>
              <th>Weight</th>
              <th>Subject</th>
              <th>Classes</th>
              <th>Window</th>
              <th>Qs</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {exams.map((e) => (
              <tr key={e.id} className="border-t border-slate-100">
                <td className="py-2.5">
                  <span className={`rounded px-2 py-0.5 text-xs font-bold ${e.kind === "CA" ? "bg-amber-100 text-amber-800" : "bg-purple-100 text-purple-800"}`}>
                    {e.kind === "CA" ? "CA" : "Exam"}
                  </span>
                </td>
                <td className="font-semibold text-slate-800">{e.title}</td>
                <td className="text-xs font-medium text-slate-600">{e.weightMarks ?? (e.kind === "CA" ? 20 : 60)}%</td>
                <td>{e.subject.name}</td>
                <td>{e.classes.map((c: any) => c.class.name).join(", ") || "—"}</td>
                <td className="whitespace-nowrap text-xs text-slate-600">{fmt(e.startAt)} → {fmt(e.endAt)}</td>
                <td>{e._count.questions}</td>
                <td>
                  <span className={`rounded px-2 py-0.5 text-xs font-medium ${statusBadge[e.status]}`}>
                    {e.status.toLowerCase()}
                  </span>
                </td>
                <td className="text-right space-x-1 whitespace-nowrap">
                  <button className={btnGhost} onClick={() => setEditing(e.id)}>Edit</button>
                  {e.status !== "DRAFT" && (
                    <>
                      <button className={btnGhost} onClick={() => setViewingEssays(e.id)}>Mark essays</button>
                      <button id={`results-${e.id}`} className={btnGhost} onClick={() => setViewingResults(e.id)}>Results</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {exams.length === 0 && (
              <tr>
                <td colSpan={9} className="py-4 text-center text-slate-500">
                  No assessments created yet. Click "New assessment" to create one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function ExamEditor({ id: initialId, existingExams, onBack }: { id: string | null; existingExams: any[]; onBack: () => void }) {
  const [id, setId] = useState(initialId);
  const [opts, setOpts] = useState<Options | null>(null);
  const [exam, setExam] = useState<any>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [f, setF] = useState<any>({
    title: "",
    kind: "EXAM" as ExamKind,
    weightMarks: 60,
    calculator: "NONE" as CalculatorType,
    subjectId: "",
    instructions: "",
    termId: "",
    classIds: [] as string[],
    startAt: "",
    endAt: "",
    durationMinutes: 45,
    shuffleQuestions: true,
    shuffleOptions: true,
    allowBacktrack: true,
    allowUnanswered: true,
    allowResume: true,
    resultRelease: "AFTER_APPROVAL",
    negativeMarking: false,
    negativeMarkFraction: 0.25,
  });

  const [notice, setNotice] = useState("");
  const { busy, error, setError, run } = useAction();

  async function reload(examId = id) {
    if (!examId) return;
    const e = await api(`/exams/${examId}`);
    setExam(e);
    setF({
      title: e.title,
      kind: e.kind ?? "EXAM",
      weightMarks: e.weightMarks ?? (e.kind === "CA" ? 20 : 60),
      calculator: e.calculator ?? "NONE",
      subjectId: e.subjectId,
      instructions: e.instructions ?? "",
      termId: e.termId ?? "",
      classIds: e.classes.map((c: any) => c.classId),
      startAt: toLocal(e.startAt),
      endAt: toLocal(e.endAt),
      durationMinutes: e.durationMinutes,
      shuffleQuestions: e.shuffleQuestions,
      shuffleOptions: e.shuffleOptions,
      allowBacktrack: e.allowBacktrack,
      allowUnanswered: e.allowUnanswered,
      allowResume: e.allowResume,
      resultRelease: e.resultRelease,
      negativeMarking: e.negativeMarking,
      negativeMarkFraction: e.negativeMarkFraction,
    });
  }

  useEffect(() => {
    api("/teaching/options").then((res: Options) => {
      setOpts(res);
      if (!id) {
        const cur = res.terms.find((t) => t.isCurrent);
        if (cur) setF((prev: any) => ({ ...prev, termId: cur.id }));
      }
    });
    reload();
  }, []);

  if (!opts) return <p className="text-slate-500">Loading…</p>;

  const locked = !!exam && exam.status !== "DRAFT";
  const set = (patch: any) => setF({ ...f, ...patch });
  const allowedClasses = opts.classes.filter((c) => !opts.pairs || opts.pairs.some((p) => p.classId === c.id && p.subjectId === f.subjectId));

  // Live assessment overlap detection check
  let overlapConflict: any = null;
  if (f.startAt && f.endAt && f.classIds.length > 0) {
    try {
      const candidate = {
        id: id || "temp-draft",
        kind: f.kind,
        startAt: fromLocal(f.startAt),
        endAt: fromLocal(f.endAt),
        classIds: f.classIds,
      };
      const check = checkAssessmentOverlap(candidate, existingExams);
      if (check.overlap) {
        overlapConflict = check;
      }
    } catch {}
  }

  const payload = () => ({
    title: f.title,
    kind: f.kind,
    weightMarks: Number(f.weightMarks),
    calculator: f.calculator,
    instructions: f.instructions || null,
    termId: f.termId || null,
    classIds: f.classIds,
    startAt: fromLocal(f.startAt),
    endAt: fromLocal(f.endAt),
    durationMinutes: Number(f.durationMinutes),
    shuffleQuestions: f.shuffleQuestions,
    shuffleOptions: f.shuffleOptions,
    allowBacktrack: f.allowBacktrack,
    allowUnanswered: f.allowUnanswered,
    allowResume: f.allowResume,
    resultRelease: f.resultRelease,
    negativeMarking: f.negativeMarking,
    negativeMarkFraction: f.negativeMarking ? Number(f.negativeMarkFraction) : 0,
  });

  async function save() {
    setNotice("");
    const r = await run(async () => {
      if (id) {
        await api(`/exams/${id}`, "PATCH", payload());
        return id;
      }
      const created = await api("/exams", "POST", { ...payload(), subjectId: f.subjectId });
      return created.id as string;
    });
    if (r) {
      setId(r);
      await reload(r);
      setNotice("Saved draft.");
      return r;
    }
    return null;
  }

  const action = (path: string, text: string) =>
    run(() => api(`/exams/${id}/${path}`, "POST")).then((r) => {
      if (r) {
        setNotice(text);
        reload();
      }
    });

  const readyDetails = f.title.trim().length >= 3 && f.subjectId && f.classIds.length > 0 && f.startAt && f.endAt;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <button className={btnGhost} onClick={onBack}>← Back to assessments</button>
        {exam && (
          <span className={`rounded px-2.5 py-0.5 text-xs font-semibold ${statusBadge[exam.status]}`}>
            {exam.status.toLowerCase()}{exam.status !== "DRAFT" && ` · ${exam.totalMarks} marks`}
          </span>
        )}
      </div>

      {/* 3-Step Wizard Progress Bar */}
      <nav className="flex items-center justify-between border-b border-slate-200 pb-3 text-sm">
        <div className="flex gap-2">
          <button
            onClick={() => setStep(1)}
            className={`rounded-md px-3 py-1 font-semibold ${step === 1 ? "bg-emerald-700 text-white" : "text-slate-600 hover:bg-slate-100"}`}
          >
            1. Details & Schedule
          </button>
          <button
            onClick={async () => {
              if (!id) {
                const savedId = await save();
                if (savedId) setStep(2);
              } else {
                setStep(2);
              }
            }}
            disabled={!readyDetails}
            className={`rounded-md px-3 py-1 font-semibold ${step === 2 ? "bg-emerald-700 text-white" : "text-slate-600 hover:bg-slate-100 disabled:opacity-40"}`}
          >
            2. Questions ({exam?.questions?.length || 0})
          </button>
          <button
            onClick={() => setStep(3)}
            disabled={!id || (exam?.questions?.length || 0) === 0}
            className={`rounded-md px-3 py-1 font-semibold ${step === 3 ? "bg-emerald-700 text-white" : "text-slate-600 hover:bg-slate-100 disabled:opacity-40"}`}
          >
            3. Review & Publish
          </button>
        </div>
      </nav>

      {error && <Notice kind="error">{error}</Notice>}
      {notice && <Notice kind="ok">{notice}</Notice>}
      {locked && (
        <Notice kind="ok">
          This assessment is {exam.status.toLowerCase()} and cannot be edited. {exam.status === "PUBLISHED" && "Unpublish it to make changes."}
        </Notice>
      )}

      {/* Live CA vs Exam overlap warning */}
      {overlapConflict && (
        <div className="rounded-lg border-2 border-red-500 bg-red-50 p-4 text-sm text-red-900 shadow-sm">
          <p className="font-bold text-base flex items-center gap-1.5">
            <span>⚠</span> Assessment Scheduling Conflict Detected
          </p>
          <p className="mt-1">
            This <strong>{f.kind}</strong> has an overlapping time window with <strong>"{overlapConflict.conflict?.title}"</strong> (a {overlapConflict.conflict?.kind}) for class <strong>{overlapConflict.conflictClass}</strong> ({fmt(overlapConflict.conflict?.startAt)} to {fmt(overlapConflict.conflict?.endAt)}).
          </p>
          <p className="mt-2 text-xs font-semibold text-red-700">
            Rule: Continuous Assessments (CA) and Exams cannot overlap for the same class. Please adjust the opening or closing time before publishing.
          </p>
        </div>
      )}

      {/* STEP 1: Details */}
      {step === 1 && (
        <fieldset disabled={locked} className="space-y-5">
          <Card title="Assessment Details">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <Field label="Assessment Title">
                  <input
                    className={`${inputCls} text-base font-semibold`}
                    value={f.title}
                    onChange={(e) => set({ title: e.target.value })}
                    placeholder="e.g. First Term Mathematics Examination"
                  />
                </Field>
              </div>

              <Field label="Assessment Type">
                <select
                  className={inputCls}
                  value={f.kind}
                  onChange={(e) => {
                    const kind = e.target.value as ExamKind;
                    set({ kind, weightMarks: kind === "CA" ? 20 : 60 });
                  }}
                >
                  <option value="CA">Continuous Assessment (CA)</option>
                  <option value="EXAM">Final Examination (EXAM)</option>
                </select>
              </Field>

              <Field label="Term Weight Marks (out of 100%)">
                <input
                  type="number"
                  min={1}
                  max={100}
                  className={inputCls}
                  value={f.weightMarks}
                  onChange={(e) => set({ weightMarks: Number(e.target.value) || 1 })}
                />
              </Field>

              <Field label="Built-in Calculator">
                <select
                  className={inputCls}
                  value={f.calculator}
                  onChange={(e) => set({ calculator: e.target.value as CalculatorType })}
                >
                  <option value="NONE">None (No calculator)</option>
                  <option value="BASIC">Basic (+, -, ×, ÷, %, √)</option>
                  <option value="SCIENTIFIC">Scientific (trig, log, powers, brackets)</option>
                </select>
              </Field>

              <Field label="Subject">
                <select
                  className={inputCls}
                  disabled={!!id || locked}
                  value={f.subjectId}
                  onChange={(e) => set({ subjectId: e.target.value, classIds: [] })}
                >
                  <option value="">Select subject…</option>
                  {opts.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Academic Term">
                <select className={inputCls} value={f.termId} onChange={(e) => set({ termId: e.target.value })}>
                  <option value="">None</option>
                  {opts.terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}{t.isCurrent ? " (current)" : ""}
                    </option>
                  ))}
                </select>
              </Field>

              <div className="md:col-span-2">
                <Field label="Instructions shown to students">
                  <textarea
                    className={inputCls}
                    rows={2}
                    value={f.instructions}
                    onChange={(e) => set({ instructions: e.target.value })}
                    placeholder="Instructions or rules shown on the student's screen before starting."
                  />
                </Field>
              </div>

              <div className="md:col-span-2">
                <span className="mb-1 block text-sm font-medium text-slate-700">Eligible Classes</span>
                <div className="flex flex-wrap gap-3 text-sm">
                  {allowedClasses.map((c) => (
                    <label key={c.id} className="flex items-center gap-1.5 cursor-pointer rounded border border-slate-200 bg-white px-2.5 py-1">
                      <input
                        type="checkbox"
                        checked={f.classIds.includes(c.id)}
                        onChange={(e) =>
                          set({
                            classIds: e.target.checked
                              ? [...f.classIds, c.id]
                              : f.classIds.filter((x: string) => x !== c.id),
                          })
                        }
                      />
                      {c.name}
                    </label>
                  ))}
                  {f.subjectId && allowedClasses.length === 0 && (
                    <span className="text-amber-700 text-xs">No classes are assigned to you for this subject.</span>
                  )}
                  {!f.subjectId && <span className="text-slate-500 text-xs">Choose a subject first.</span>}
                </div>
              </div>
            </div>
          </Card>

          <Card title="Schedule and Rules">
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Opens (Start Window)">
                <input className={inputCls} type="datetime-local" value={f.startAt} onChange={(e) => set({ startAt: e.target.value })} />
              </Field>
              <Field label="Closes (End Window)">
                <input className={inputCls} type="datetime-local" value={f.endAt} onChange={(e) => set({ endAt: e.target.value })} />
              </Field>
              <Field label="Duration (minutes)">
                <input className={inputCls} type="number" min={1} value={f.durationMinutes} onChange={(e) => set({ durationMinutes: e.target.value })} />
              </Field>
            </div>

            <div className="mt-4 grid gap-2.5 text-sm sm:grid-cols-2">
              {[
                ["shuffleQuestions", "Shuffle question order for each student"],
                ["shuffleOptions", "Shuffle multiple choice answer options"],
                ["allowBacktrack", "Allow students to navigate back to earlier questions"],
                ["allowUnanswered", "Allow submitting exam with unanswered MCQ questions"],
                ["allowResume", "Allow resuming an interrupted attempt if browser closes"],
              ].map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={f[k]} onChange={(e) => set({ [k]: e.target.checked })} />
                  {label}
                </label>
              ))}

              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={f.negativeMarking} onChange={(e) => set({ negativeMarking: e.target.checked })} />
                Negative marking
              </label>

              {f.negativeMarking && (
                <label className="flex items-center gap-2">
                  Deduct{" "}
                  <input
                    className={`${inputCls} !w-20`}
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={f.negativeMarkFraction}
                    onChange={(e) => set({ negativeMarkFraction: e.target.value })}
                  />{" "}
                  fraction per wrong answer
                </label>
              )}
            </div>

            <div className="mt-4 max-w-xs">
              <Field label="Results Release Policy">
                <select className={inputCls} value={f.resultRelease} onChange={(e) => set({ resultRelease: e.target.value })}>
                  <option value="AFTER_APPROVAL">Released after teacher/admin approval</option>
                  <option value="IMMEDIATE">Shown immediately after submit (MCQ only)</option>
                </select>
              </Field>
            </div>
          </Card>

          <div className="flex items-center justify-between">
            <button className={btnGhost} onClick={onBack}>Cancel</button>
            <button
              className={btnCls}
              disabled={busy || !readyDetails}
              onClick={async () => {
                const savedId = await save();
                if (savedId) setStep(2);
              }}
            >
              Save & Next: Pick Questions →
            </button>
          </div>
        </fieldset>
      )}

      {/* STEP 2: Questions */}
      {step === 2 && id && exam && (
        <div className="space-y-5">
          <QuestionPicker exam={exam} locked={locked} onChanged={() => reload()} />
          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            <button className={btnGhost} onClick={() => setStep(1)}>← Back to Details</button>
            <button
              className={btnCls}
              disabled={exam.questions.length === 0}
              onClick={() => setStep(3)}
            >
              Next: Review & Publish →
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: Review & Publish */}
      {step === 3 && id && exam && (
        <div className="space-y-5">
          <Card title="Assessment Summary & Readiness Review">
            <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4 text-sm">
              <div className="rounded-lg bg-slate-50 p-3">
                <span className="text-xs text-slate-500 block">Assessment Type</span>
                <span className="font-bold text-slate-800">{exam.kind} ({exam.weightMarks}%)</span>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <span className="text-xs text-slate-500 block">Duration & Calculator</span>
                <span className="font-bold text-slate-800">{exam.durationMinutes} mins · Calc: {exam.calculator}</span>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <span className="text-xs text-slate-500 block">Questions Selected</span>
                <span className="font-bold text-slate-800">{exam.questions.length} questions ({Number(exam.questions.reduce((total: number, question: any) => total + Number(question.marks || 0), 0).toFixed(2))} marks)</span>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <span className="text-xs text-slate-500 block">Scheduling Conflict Status</span>
                {overlapConflict ? (
                  <span className="font-bold text-red-600">CONFLICT DETECTED</span>
                ) : (
                  <span className="font-bold text-emerald-700">Clear (No conflicts)</span>
                )}
              </div>
            </div>

            <div className="mt-4 rounded-md border border-slate-200 bg-white p-3 text-xs text-slate-600 space-y-1">
              <p><strong>Window:</strong> {fmt(exam.startAt)} to {fmt(exam.endAt)}</p>
              <p><strong>Classes:</strong> {exam.classes.map((c: any) => c.class.name).join(", ")}</p>
              <p><strong>Snapshot:</strong> Publishing will take an immutable snapshot copy of every question and option text. Changes to the question bank afterwards will not affect this sitting.</p>
            </div>
          </Card>

          <Card title="Publish Assessment">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {exam.status === "DRAFT" && (
                <button
                  className={`${btnCls} bg-emerald-600 hover:bg-emerald-700`}
                  disabled={busy || !!overlapConflict || exam.questions.length === 0}
                  onClick={() => action("publish", "Assessment successfully published. Ready for students.")}
                >
                  Publish Assessment Now
                </button>
              )}
              {exam.status === "PUBLISHED" && (
                <>
                  <button className={btnGhost} onClick={() => action("unpublish", "Returned to draft.")}>Unpublish</button>
                  <button className={btnGhost} onClick={() => confirm("Close this exam? Students will no longer be able to start it.") && action("close", "Exam closed.")}>Close exam</button>
                </>
              )}
              {exam.status === "DRAFT" && (
                <button className={btnGhost} onClick={() => confirm("Delete this draft?") && run(() => api(`/exams/${id}`, "DELETE")).then((r) => r && onBack())}>Delete draft</button>
              )}
              <span className="text-xs text-slate-500">
                {overlapConflict ? "Resolve the scheduling conflict above before publishing." : exam.questions.length === 0 ? "Add at least 1 question in Step 2 to publish." : "Ready to publish."}
              </span>
            </div>
          </Card>

          <AttemptsCard examId={id} />

          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            <button className={btnGhost} onClick={() => setStep(2)}>← Back to Questions</button>
          </div>
        </div>
      )}
    </div>
  );
}

function QuestionPicker({ exam, locked, onChanged }: { exam: any; locked: boolean; onChanged: () => void }) {
  const [banks, setBanks] = useState<any[]>([]);
  const [bankId, setBankId] = useState("");
  const [pool, setPool] = useState<any[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [count, setCount] = useState(10);
  const { busy, error, run } = useAction();

  const current: { questionId: string; marks: number; question: { text: string; type?: string } }[] = exam.questions;
  const currentIds = new Set(current.map((q) => q.questionId));
  const objectives = current.filter((q) => q.question.type !== "ESSAY");
  const essays = current.filter((q) => q.question.type === "ESSAY");
  const [sectionTotals, setSectionTotals] = useState({ objective: "0.00", essay: "0.00" });
  const [totalError, setTotalError] = useState("");

  useEffect(() => {
    setSectionTotals({
      objective: objectives.reduce((sum, q) => sum + q.marks, 0).toFixed(2),
      essay: essays.reduce((sum, q) => sum + q.marks, 0).toFixed(2),
    });
    setTotalError("");
  }, [exam.questions]);

  const put = (items: { questionId: string; marks: number }[]) =>
    run(() => api(`/exams/${exam.id}/questions`, "PUT", { items })).then((r) => r && onChanged());
  const items = current.map((q) => ({ questionId: q.questionId, marks: q.marks }));
  const available = pool.filter((q) => !currentIds.has(q.id));

  const applySectionTotals = async () => {
    setTotalError("");
    const sections = [
      { name: "Objective", questions: objectives, value: sectionTotals.objective },
      { name: "Essay", questions: essays, value: sectionTotals.essay },
    ];
    const adjusted = [...items];
    const uneven: string[] = [];
    for (const section of sections) {
      if (section.questions.length === 0) continue;
      const amount = Number(section.value);
      if (!Number.isFinite(amount) || amount <= 0) {
        setTotalError(`${section.name} total must be greater than zero. Check your marks.`);
        return;
      }
      const cents = Math.round(amount * 100);
      if (Math.abs(amount * 100 - cents) > 1e-7) {
        setTotalError(`${section.name} total must use no more than two decimal places. Check your marks.`);
        return;
      }
      if (cents < section.questions.length || cents > section.questions.length * 10000) {
        setTotalError(`${section.name} total must give each question at least 0.01 and no more than 100 marks. Check your marks.`);
        return;
      }
      const each = Math.floor(cents / section.questions.length);
      const extraCents = cents % section.questions.length;
      if (extraCents > 0) {
        uneven.push(`${section.name}: ${extraCents} question(s) get ${((each + 1) / 100).toFixed(2)}, the rest get ${(each / 100).toFixed(2)}`);
      }
      section.questions.forEach((question, index) => {
        const item = adjusted.find((x) => x.questionId === question.questionId);
        if (item) item.marks = (each + (index < extraCents ? 1 : 0)) / 100;
      });
    }
    if (uneven.length > 0 && !confirm(`These totals cannot be divided exactly equally to two decimal places. They will be distributed as evenly as possible:\n\n${uneven.join("\n")}\n\nCheck your marks. Continue?`)) return;
    setTotalError("");
    await put(adjusted);
  };
  useEffect(() => {
    api<any[]>("/banks").then((b) => setBanks(b.filter((x) => x.subject.id === exam.subjectId)));
  }, [exam.subjectId]);

  useEffect(() => {
    setPicked([]);
    if (bankId) api(`/banks/${bankId}/questions`).then((r) => setPool(r.questions));
    else setPool([]);
  }, [bankId]);


  return (
    <Card title={`Questions: ${current.length} selected`}>
      {error && <Notice kind="error">{error}</Notice>}
      {totalError && <Notice kind="error">{totalError}</Notice>}
      {!locked && (
        <div className="mb-4 rounded border border-slate-200 bg-slate-50 p-3">
          <p className="mb-2 text-sm font-semibold text-slate-800">Section marks</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={`Objective total (${objectives.length} questions)`}>
              <input className={inputCls} type="number" min={objectives.length * 0.01} max={objectives.length * 100} step="0.01" disabled={objectives.length === 0} value={sectionTotals.objective} onChange={(e) => setSectionTotals({ ...sectionTotals, objective: e.target.value })} />
            </Field>
            <Field label={`Essay total (${essays.length} questions)`}>
              <input className={inputCls} type="number" min={essays.length * 0.01} max={essays.length * 100} step="0.01" disabled={essays.length === 0} value={sectionTotals.essay} onChange={(e) => setSectionTotals({ ...sectionTotals, essay: e.target.value })} />
            </Field>
          </div>
          <p className="mt-2 text-xs text-slate-600">Click apply to divide each section total as evenly as possible across its questions.</p>
          <button className={`${btnGhost} mt-2`} disabled={busy || current.length === 0} onClick={applySectionTotals}>Apply section totals</button>
        </div>
      )}
      <ol className="mb-4 space-y-2 text-sm">
        {current.map((q, i) => (
          <li key={q.questionId} className="flex items-center gap-2 rounded border border-slate-100 bg-slate-50/50 p-2">
            <span className="w-6 text-slate-400 font-bold">{i + 1}.</span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${q.question.type === "ESSAY" ? "bg-purple-100 text-purple-800" : "bg-blue-100 text-blue-800"}`}>
              {q.question.type === "ESSAY" ? "Essay" : "MCQ"}
            </span>
            <span className="flex-1 truncate font-medium text-slate-800">{q.question.text}</span>
            <span className="text-xs font-medium text-slate-500">{q.marks} marks assigned</span>
            {!locked && (
              <button className={btnGhost} onClick={() => put(items.filter((x) => x.questionId !== q.questionId))}>
                Remove
              </button>
            )}
          </li>
        ))}
        {current.length === 0 && <li className="text-slate-500 py-3 text-center">No questions selected yet. Add questions below.</li>}
      </ol>

      {!locked && (
        <div className="space-y-4 border-t border-slate-100 pt-4">
          <div className="max-w-sm">
            <Field label="Add questions from question bank">
              <select className={inputCls} value={bankId} onChange={(e) => setBankId(e.target.value)}>
                <option value="">Select a bank…</option>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b._count.questions} questions)
                  </option>
                ))}
              </select>
            </Field>
            {banks.length === 0 && (
              <p className="mt-1 text-xs text-amber-700">No question banks for this subject yet. Create questions in the Question banks tab.</p>
            )}
          </div>

          {bankId && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm bg-slate-50 p-2.5 rounded-md">
                <span>Add</span>
                <input className={`${inputCls} !w-20 font-bold`} type="number" min={1} value={count} onChange={(e) => setCount(Number(e.target.value))} />
                <span>random questions from this bank</span>
                <button
                  className={btnGhost}
                  disabled={busy}
                  onClick={() =>
                    run(() => api(`/exams/${exam.id}/questions/random`, "POST", { bankId, count })).then((r) => r && onChanged())
                  }
                >
                  Pick randomly
                </button>
                <span className="text-xs text-slate-500">({available.length} available)</span>
              </div>

              <ul className="max-h-64 space-y-1.5 overflow-y-auto rounded border border-slate-200 p-2 text-sm">
                {available.map((q) => (
                  <li key={q.id}>
                    <label className="flex items-start gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={picked.includes(q.id)}
                        onChange={(e) => setPicked(e.target.checked ? [...picked, q.id] : picked.filter((x) => x !== q.id))}
                      />
                      <span>
                        <span className={`mr-1.5 rounded px-1 text-[10px] font-bold ${q.type === "ESSAY" ? "bg-purple-100 text-purple-800" : "bg-blue-100 text-blue-800"}`}>
                          {q.type === "ESSAY" ? "Essay" : "MCQ"}
                        </span>
                        {q.text} <span className="text-slate-400 font-semibold">({q.marks} marks)</span>
                      </span>
                    </label>
                  </li>
                ))}
                {available.length === 0 && <li className="text-slate-500 py-2 text-center">Nothing left to add from this bank.</li>}
              </ul>

              <button
                className={btnCls}
                disabled={busy || picked.length === 0}
                onClick={() =>
                  put([...items, ...pool.filter((q) => picked.includes(q.id)).map((q) => ({ questionId: q.id, marks: q.marks }))]).then(
                    () => setPicked([])
                  )
                }
              >
                Add {picked.length || ""} selected questions
              </button>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

function AttemptsCard({ examId }: { examId: string }) {
  const [data, setData] = useState<{ eligible: number; attempts: any[] } | null>(null);
  const { error, run } = useAction();
  const load = () => api(`/exams/${examId}/attempts`).then(setData);

  useEffect(() => {
    load();
    const t = window.setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [examId]);

  if (!data) return null;
  const count = (s: string) => data.attempts.filter((a) => a.status === s).length;
  const done = count("SUBMITTED") + count("EXPIRED");

  return (
    <Card
      title={`Candidate Attempts · ${data.attempts.length} of ${data.eligible} students started`}
      action={<button className={btnGhost} onClick={load}>Refresh</button>}
    >
      {error && <Notice kind="error">{error}</Notice>}
      <p className="mb-3 text-sm text-slate-600">
        {count("IN_PROGRESS")} in progress · {done} submitted · {Math.max(0, data.eligible - data.attempts.length)} not started
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500 text-xs">
              <th className="py-1">Paper Code</th>
              <th>Student</th>
              <th>Status</th>
              <th>Started</th>
              <th>Submitted</th>
              <th>Score</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data.attempts.map((a) => (
              <tr key={a.id} className="border-t border-slate-100">
                <td className="py-1.5 font-mono font-bold text-purple-700">{a.paperCode || "—"}</td>
                <td>
                  {a.student.fullName} <span className="text-slate-400">({a.student.username})</span>
                </td>
                <td>
                  <span className={`rounded px-1.5 py-0.5 text-xs ${a.status === "IN_PROGRESS" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
                    {a.status === "IN_PROGRESS" ? "In progress" : a.status === "EXPIRED" ? "Auto-submitted" : "Submitted"}
                  </span>
                </td>
                <td className="whitespace-nowrap text-xs">{fmt(a.startedAt)}</td>
                <td className="whitespace-nowrap text-xs">{a.submittedAt ? fmt(a.submittedAt) : "—"}</td>
                <td className="font-semibold">{a.score != null ? `${a.score} / ${a.totalMarks}` : "—"}</td>
                <td className="text-right">
                  {a.status !== "VOIDED" && <button
                    className={`${btnGhost} text-amber-700 hover:text-amber-800`}
                    onClick={async () => {
                      const reason = prompt(`Void ${a.student.fullName}'s attempt and allow a make-up sitting. Their answers will be kept. Enter a reason:`);
                      if (reason?.trim()) await run(() => api(`/exams/${examId}/attempts/${a.id}/void`, "POST", { reason: reason.trim() })).then(load);
                    }}
                  >
                    Void and allow make-up
                  </button>}
                </td>
              </tr>
            ))}
            {data.attempts.length === 0 && (
              <tr>
                <td colSpan={7} className="py-3 text-slate-500 text-center">
                  No student has started yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
