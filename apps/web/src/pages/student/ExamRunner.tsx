import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { btnCls } from "../../lib/ui";
import CalculatorModal from "./CalculatorModal";
import ExamHelpModal from "./ExamHelpModal";

type Question = {
  id: string;
  type?: "MCQ" | "ESSAY";
  text: string;
  marks: number;
  imagePath?: string | null;
  options: { id: string; text: string }[];
};

type Loaded = {
  serverTime: string;
  attempt: {
    id: string;
    paperCode?: string | null;
    status: "IN_PROGRESS" | "SUBMITTED" | "EXPIRED";
    deadlineAt: string;
    furthestIndex: number;
  };
  exam: {
    title: string;
    kind?: "CA" | "EXAM";
    calculator?: "NONE" | "BASIC" | "SCIENTIFIC";
    instructions: string | null;
    allowBacktrack: boolean;
    allowUnanswered: boolean;
  };
  questions?: Question[];
  answers?: Record<string, { optionId: string | null; version: number }>;
  result?: {
    released: boolean;
    score?: number;
    objectiveScore?: number;
    essayScore?: number;
    paperCode?: string | null;
    totalMarks?: number;
    correct?: number;
    wrong?: number;
    unanswered?: number;
    baseScore?: number;
    grade?: string;
    remark?: string;
    passed?: boolean;
    adjustments?: { delta: number; reason: string }[];
  };
};

type Pending = { optionId: string | null; version: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    x = s % 60;
  return `${h ? h + ":" : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(x).padStart(2, "0")}`;
};

export default function ExamRunner({ attemptId, onExit }: { attemptId: string; onExit: () => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [branding, setBranding] = useState<{ hasLogo: boolean; version: number }>({ hasLogo: false, version: 0 });
  const [loadError, setLoadError] = useState("");
  const [idx, setIdx] = useState(0);
  const [selected, setSelected] = useState<Record<string, string | null>>({});
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const [remaining, setRemaining] = useState(Infinity);
  const [pendingCount, setPendingCount] = useState(0);
  const [saveProblem, setSaveProblem] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [showCalc, setShowCalc] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [textSize, setTextSize] = useState<"small" | "normal" | "large" | "xlarge">("normal");

  const offset = useRef(0);
  const versions = useRef<Record<string, number>>({});
  const pending = useRef<Map<string, Pending>>(new Map());
  const flushing = useRef(false);
  const finished = useRef(false);
  const storeKey = `cbt:pending:${attemptId}`;

  const persist = () => {
    try {
      localStorage.setItem(storeKey, JSON.stringify([...pending.current]));
    } catch {}
  };
  const syncClock = (serverTime: string) => {
    offset.current = new Date(serverTime).getTime() - Date.now();
  };

  const load = useCallback(async () => {
    try {
      const d = await api<Loaded>(`/student/attempts/${attemptId}`);
      syncClock(d.serverTime);
      if (d.attempt.status === "IN_PROGRESS" && d.questions) {
        const sel: Record<string, string | null> = {};
        for (const q of d.questions) {
          const a = d.answers?.[q.id];
          sel[q.id] = a?.optionId ?? null;
          versions.current[q.id] = a?.version ?? 0;
        }
        try {
          const stored: [string, Pending][] = JSON.parse(localStorage.getItem(storeKey) || "[]");
          for (const [qid, p] of stored) {
            if (p.version > (versions.current[qid] ?? 0) && qid in sel) {
              sel[qid] = p.optionId;
              versions.current[qid] = p.version;
              pending.current.set(qid, p);
            }
          }
        } catch {}
        setSelected(sel);
        setPendingCount(pending.current.size);
        const stored = Number(sessionStorage.getItem(`cbt:idx:${attemptId}`) || 0);
        setIdx(d.exam.allowBacktrack ? Math.min(stored, d.questions.length - 1) : Math.min(d.attempt.furthestIndex, d.questions.length - 1));
      } else {
        finished.current = true;
        try {
          localStorage.removeItem(storeKey);
        } catch {}
      }
      setData(d);
    } catch (e: any) {
      setLoadError(e.message ?? "Could not load the exam");
    }
  }, [attemptId, storeKey]);

  useEffect(() => {
    load();
    api<{ hasLogo: boolean; version: number }>("/branding").then(setBranding).catch(() => {});
  }, [load]);

  // Autosave queue
  const flush = useCallback(async () => {
    if (flushing.current || finished.current) return;
    flushing.current = true;
    let delay = 1000;
    try {
      while (pending.current.size && !finished.current) {
        const [qid, p] = pending.current.entries().next().value as [string, Pending];
        try {
          const r = await api<{ serverTime: string }>(`/student/attempts/${attemptId}/answers/${qid}`, "PUT", {
            optionId: p.optionId,
            version: p.version,
          });
          syncClock(r.serverTime);
          if (pending.current.get(qid)?.version === p.version) pending.current.delete(qid);
          persist();
          setPendingCount(pending.current.size);
          setSaveProblem(false);
          delay = 1000;
        } catch (e) {
          if (e instanceof ApiError && e.code === "FINISHED") {
            await load();
            return;
          }
          if (e instanceof ApiError && e.status === 401) {
            setSaveProblem(true);
            return;
          }
          if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
            setSaveProblem(true);
            setSubmitError(`Answer is still waiting to save: ${e.message}. It remains on this device. Reconnect and retry.`);
            return;
          }
          setSaveProblem(true);
          await sleep(delay);
          delay = Math.min(delay * 2, 8000);
        }
      }
    } finally {
      flushing.current = false;
    }
  }, [attemptId, load]);

  useEffect(() => {
    const on = () => {
      setOnline(true);
      flush();
    };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const t = window.setInterval(() => {
      if (pending.current.size) flush();
    }, 5000);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      clearInterval(t);
    };
  }, [flush]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!finished.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  function choose(qid: string, optionId: string) {
    const next = selected[qid] === optionId ? null : optionId;
    const version = (versions.current[qid] ?? 0) + 1;
    versions.current[qid] = version;
    pending.current.set(qid, { optionId: next, version });
    persist();
    setPendingCount(pending.current.size);
    setSelected((s) => ({ ...s, [qid]: next }));
    flush();
  }

  const submit = useCallback(
    async (auto = false) => {
      if (submitting || finished.current) return;
      setSubmitting(true);
      setSubmitError("");
      const waitUntil = Date.now() + (auto ? 4000 : 20000);
      while (pending.current.size && Date.now() < waitUntil) {
        flush();
        await sleep(400);
      }
      if (pending.current.size && !auto) {
        setSubmitting(false);
        setSubmitError("Some answers have not been saved yet. Check your connection and try again — nothing has been lost.");
        return;
      }
      try {
        await api(`/student/attempts/${attemptId}/submit`, "POST");
        await load();
      } catch (e: any) {
        setSubmitError(
          auto ? "Time is up. Reconnect to the network — your saved answers will be submitted automatically." : e.message
        );
        if (auto) {
          for (let i = 0; i < 30 && !finished.current; i++) {
            await sleep(5000);
            try {
              await load();
            } catch {}
          }
        }
      } finally {
        setSubmitting(false);
        setConfirming(false);
      }
    },
    [attemptId, flush, load, submitting]
  );

  const autoSubmitted = useRef(false);
  useEffect(() => {
    if (!data || data.attempt.status !== "IN_PROGRESS") return;
    const deadline = new Date(data.attempt.deadlineAt).getTime();
    const tick = () => {
      const left = deadline - (Date.now() + offset.current);
      setRemaining(left);
      if (left <= 0 && !autoSubmitted.current) {
        autoSubmitted.current = true;
        submit(true);
      }
    };
    tick();
    const t = window.setInterval(tick, 500);
    return () => clearInterval(t);
  }, [data, submit]);

  useEffect(() => {
    sessionStorage.setItem(`cbt:idx:${attemptId}`, String(idx));
  }, [idx, attemptId]);

  if (loadError)
    return (
      <div className="space-y-3">
        <p className="rounded-lg bg-red-50 p-4 text-red-700 font-medium">{loadError}</p>
        <button className={btnCls} onClick={onExit}>
          Back
        </button>
      </div>
    );

  if (!data) return <p className="text-slate-500 text-center py-10">Loading exam…</p>;

  // ---- Finished Screen ----
  if (data.attempt.status !== "IN_PROGRESS") {
    const r = data.result;
    const paperCode = data.attempt.paperCode || r?.paperCode;

    return (
      <div className="mx-auto max-w-lg space-y-5 rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-lg">
        <h2 className="text-xl font-bold text-slate-800">{data.exam.title}</h2>
        <p className="text-emerald-700 font-medium">
          {data.attempt.status === "EXPIRED"
            ? "Time ran out and your answers were submitted automatically."
            : "Your exam has been submitted successfully."}
        </p>

        {/* Paper code reminder for physical scripts */}
        {paperCode && (
          <div className="rounded-xl border-2 border-purple-300 bg-purple-50 p-4 text-center">
            <span className="text-xs uppercase font-bold tracking-wider text-purple-700">Your Paper Code</span>
            <div className="my-1 font-mono text-4xl font-extrabold tracking-widest text-purple-900">{paperCode}</div>
            <p className="text-xs text-purple-800 font-medium">
              Write your name and this code at the top of every page of your physical answer paper.
            </p>
          </div>
        )}

        <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <p className="font-semibold text-slate-800">Next Step:</p>
          <p>Hand your paper to the supervisor and wait for dismissal.</p>
        </div>

        {r?.released ? (
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <p className="text-4xl font-extrabold text-slate-900">
              {r.score} <span className="text-xl font-normal text-slate-500">/ {r.totalMarks}</span>
            </p>
            {r.grade && (
              <p
                className={`inline-block rounded-full px-4 py-1 text-sm font-bold ${
                  r.passed ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"
                }`}
              >
                Grade {r.grade} — {r.remark} — {r.passed ? "Passed" : "Failed"}
              </p>
            )}
            <div className="rounded-lg bg-slate-50 p-2.5 text-xs text-slate-600 font-medium">
              Objective: <strong>{r.objectiveScore ?? r.score}</strong> · Essay: <strong>{r.essayScore ?? 0}</strong>
            </div>
            <p className="text-xs text-slate-500">
              {r.correct} correct · {r.wrong} wrong · {r.unanswered} unanswered
            </p>
          </div>
        ) : (
          <p className="text-sm text-slate-600 border-t border-slate-100 pt-3">
            Your results will be available once marking is completed and your teacher releases results.
          </p>
        )}

        <button className={`${btnCls} w-full min-h-[44px] text-base`} onClick={onExit}>
          Back to my exams
        </button>
      </div>
    );
  }

  const allQuestions = data.questions!;
  const mcqQuestions = allQuestions.filter((q) => q.type !== "ESSAY");
  const essayQuestions = allQuestions.filter((q) => q.type === "ESSAY");

  const isEssaySection = idx >= mcqQuestions.length;
  const currentQ = allQuestions[idx];

  const answeredMcq = mcqQuestions.filter((x) => selected[x.id]).length;
  const unansweredMcq = mcqQuestions.length - answeredMcq;
  const canBack = data.exam.allowBacktrack;
  const low = remaining < 5 * 60_000;

  const status =
    pendingCount === 0 && !saveProblem
      ? { text: "All answers saved", cls: "text-emerald-700" }
      : saveProblem || !online
      ? { text: "Not saved — check connection (retrying…)", cls: "text-red-600" }
      : { text: "Saving…", cls: "text-amber-600" };

  const textSizeCls = textSize === "xlarge" ? "text-xl" : textSize === "large" ? "text-lg" : textSize === "small" ? "text-sm" : "text-base";

  return (
    <div className="space-y-4">
      {/* Modals */}
      {showCalc && data.exam.calculator && (
        <CalculatorModal type={data.exam.calculator} onClose={() => setShowCalc(false)} />
      )}
      {showHelp && <ExamHelpModal onClose={() => setShowHelp(false)} />}

      {/* Sticky Exam Header */}
      <div className="sticky top-0 z-20 -mx-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            {branding.hasLogo && <img src={`/api/branding/logo?v=${branding.version}`} alt="School logo" className="h-9 w-9 rounded object-contain" />}
            <span className="font-bold text-slate-800 text-sm sm:text-base">{data.exam.title}</span>
            {data.exam.kind && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                {data.exam.kind}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className={status.cls}>{status.text}</span>
            {data.attempt.paperCode && (
              <span className="font-mono font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                Paper Code: {data.attempt.paperCode}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Text size controls */}
          <div className="flex items-center rounded-lg border border-slate-200 bg-white text-xs font-semibold overflow-hidden">
            <button
              onClick={() => setTextSize("normal")}
              className={`px-2 py-1.5 min-h-[36px] ${textSize === "normal" ? "bg-slate-200 text-slate-900" : "text-slate-600"}`}
              title="Standard text"
            >
              A
            </button>
            <button
              onClick={() => setTextSize((current) => current === "xlarge" ? "large" : current === "large" ? "normal" : "small")}
              className="px-2 py-1.5 min-h-[36px] text-slate-600"
              title="Decrease text size"
              aria-label="A-"
            >
              A-
            </button>
            <button
              onClick={() => setTextSize("large")}
              className={`px-2 py-1.5 min-h-[36px] ${textSize === "large" ? "bg-slate-200 text-slate-900 font-bold" : "text-slate-600"}`}
              title="Large text"
            >
              A+
            </button>
            <button
              onClick={() => setTextSize("xlarge")}
              className={`px-2 py-1.5 min-h-[36px] ${textSize === "xlarge" ? "bg-slate-200 text-slate-900 font-extrabold" : "text-slate-600"}`}
              title="Extra large text"
            >
              A++
            </button>
          </div>

          {/* Calculator button if enabled */}
          {data.exam.calculator && data.exam.calculator !== "NONE" && (
            <button
              onClick={() => setShowCalc(true)}
              className="flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 min-h-[36px]"
            >
              <span>🔢</span> Calc
            </button>
          )}

          {/* Help guide button */}
          <button
            onClick={() => setShowHelp(true)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[36px]"
          >
            ❓ Help
          </button>

          {/* Countdown Clock */}
          <div
            className={`rounded-lg px-3 py-1.5 font-mono text-lg font-bold shadow-sm ${
              low ? "bg-red-100 text-red-700 animate-pulse" : "bg-slate-100 text-slate-800"
            }`}
          >
            {Number.isFinite(remaining) ? mmss(remaining) : "--:--"}
          </div>
        </div>
      </div>

      {low && remaining > 0 && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-800 border border-amber-200">
          ⚠ Less than {remaining < 60_000 ? "a minute" : "5 minutes"} remaining! Please finish answering and prepare to submit.
        </div>
      )}

      {/* Main Content Area */}
      <div className="grid gap-4 md:grid-cols-[1fr_18rem]">
        {/* Question Panel */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          {!isEssaySection ? (
            /* MCQ Question View */
            <div>
              <div className="mb-3 flex items-center justify-between text-xs font-semibold text-slate-500">
                <span className="uppercase tracking-wider">
                  Section A · Objective · Question {idx + 1} of {mcqQuestions.length} ({currentQ.marks} mark{currentQ.marks > 1 ? "s" : ""})
                </span>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={flagged.has(currentQ.id)}
                    onChange={(e) => {
                      const n = new Set(flagged);
                      e.target.checked ? n.add(currentQ.id) : n.delete(currentQ.id);
                      setFlagged(n);
                    }}
                  />
                  Flag for review
                </label>
              </div>

              <p className={`mb-5 whitespace-pre-wrap font-semibold text-slate-800 leading-relaxed ${textSizeCls}`}>
                {currentQ.text}
              </p>

              {currentQ.imagePath && (
                <div className="mb-5 flex justify-center">
                  <img
                    src={currentQ.imagePath}
                    alt="Diagram"
                    className="max-h-72 max-w-full h-auto rounded-xl border border-slate-200 object-contain shadow-sm"
                  />
                </div>
              )}

              <div className="space-y-3" role="radiogroup">
                {currentQ.options.map((o, i) => {
                  const on = selected[currentQ.id] === o.id;
                  return (
                    <button
                      key={o.id}
                      role="radio"
                      aria-checked={on}
                      onClick={() => choose(currentQ.id, o.id)}
                      className={`flex w-full items-start gap-3.5 rounded-xl border-2 p-3.5 text-left transition active:scale-[0.99] min-h-[52px] ${
                        on
                          ? "border-emerald-600 bg-emerald-50 text-emerald-950 font-semibold shadow-sm"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 text-slate-800"
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                          on ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 bg-slate-50 text-slate-600"
                        }`}
                      >
                        {String.fromCharCode(65 + i)}
                      </span>
                      <span className={`leading-snug ${textSizeCls}`}>{o.text}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Dedicated Essay Section View */
            <div className="space-y-5">
              <div className="rounded-xl border border-purple-200 bg-purple-50 p-4">
                <div className="flex items-center gap-2">
                  <span className="text-xl">✍</span>
                  <h3 className="font-bold text-purple-900 text-base">Essay Section — Write on Paper</h3>
                </div>
                <p className="mt-1 text-xs text-purple-800 leading-relaxed">
                  Write your full name and your unique <strong>Paper Code</strong> at the top of every page of your physical answer sheet. Answer each question below on your sheet.
                </p>
                {data.attempt.paperCode && (
                  <div className="mt-3 inline-block rounded-lg bg-white px-3 py-1 font-mono text-sm font-extrabold text-purple-900 border border-purple-200 shadow-sm">
                    Paper Code: {data.attempt.paperCode}
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span className="uppercase tracking-wider">
                    Section B · Essay · Essay {idx - mcqQuestions.length + 1} of {essayQuestions.length} ({currentQ.marks} marks)
                  </span>
                </div>

                <p className={`whitespace-pre-wrap font-semibold text-slate-900 leading-relaxed ${textSizeCls}`}>
                  {currentQ.text}
                </p>

                {currentQ.imagePath && (
                  <div className="flex justify-center">
                    <img
                      src={currentQ.imagePath}
                      alt="Essay figure"
                      className="max-h-72 max-w-full h-auto rounded-xl border border-slate-200 object-contain shadow-sm"
                    />
                  </div>
                )}

                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">
                  (Read-only prompt. Write your full answer on your physical paper script.)
                </div>
              </div>
            </div>
          )}

          {/* Navigation Buttons (>= 44px tall) */}
          <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4">
            <button
              className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 min-h-[44px]"
              disabled={!canBack || idx === 0}
              onClick={() => setIdx(idx - 1)}
            >
              ← Previous
            </button>

            {idx < allQuestions.length - 1 ? (
              <button
                className={`${btnCls} min-h-[44px] px-6 text-sm`}
                onClick={async () => {
                  const next = idx + 1;
                  if (!data.exam.allowBacktrack) {
                    while (pending.current.size && online) {
                      await flush();
                      if (pending.current.size) await sleep(50);
                    }
                    if (pending.current.size) {
                      setSubmitError("Your answer is not saved yet. Check your connection before moving on.");
                      return;
                    }
                    try {
                      await api(`/student/attempts/${attemptId}/progress`, "POST", { index: next });
                    } catch (error) {
                      setSubmitError(error instanceof Error ? error.message : "Could not save question progress.");
                      return;
                    }
                  }
                  setIdx(next);
                }}
              >
                Next →
              </button>
            ) : (
              <button
                className="rounded-xl bg-emerald-700 px-6 py-2.5 text-sm font-bold text-white shadow-md hover:bg-emerald-800 min-h-[44px]"
                onClick={() => setConfirming(true)}
              >
                Finish Exam →
              </button>
            )}
          </div>
          {!canBack && <p className="mt-2 text-xs text-slate-400">Notice: Backtracking is disabled for this exam.</p>}
        </section>

        {/* Sidebar / Question Palette */}
        <aside className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Questions</span>
              <span className="text-xs font-semibold text-slate-600">
                {answeredMcq}/{mcqQuestions.length} MCQ answered
              </span>
            </div>

            {/* MCQ Palette */}
            <div className="grid grid-cols-5 gap-1.5">
              {mcqQuestions.map((x, i) => (
                <button
                  key={x.id}
                  disabled={!canBack && i < idx}
                  onClick={() => setIdx(i)}
                  className={`relative h-10 rounded-xl text-xs font-bold transition ${
                    i === idx
                      ? "ring-2 ring-emerald-600 ring-offset-1"
                      : ""
                  } ${
                    selected[x.id]
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  } disabled:opacity-40`}
                >
                  {i + 1}
                  {flagged.has(x.id) && (
                    <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white" />
                  )}
                </button>
              ))}
            </div>

            {/* Essay Palette */}
            {essayQuestions.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-purple-700">
                  Essay Questions (On Paper)
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {essayQuestions.map((x, i) => {
                    const globalIdx = mcqQuestions.length + i;
                    return (
                      <button
                        key={x.id}
                        disabled={!canBack && globalIdx < idx}
                        onClick={() => setIdx(globalIdx)}
                        className={`h-10 rounded-xl text-xs font-bold transition ${
                          globalIdx === idx
                            ? "ring-2 ring-purple-600 ring-offset-1"
                            : ""
                        } bg-purple-100 text-purple-900 hover:bg-purple-200 disabled:opacity-40`}
                      >
                        E{i + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              className="mt-5 w-full rounded-xl bg-emerald-700 py-3 text-sm font-bold text-white shadow hover:bg-emerald-800 min-h-[44px]"
              onClick={() => setConfirming(true)}
            >
              Submit Exam
            </button>
          </div>
        </aside>
      </div>

      {/* Confirmation Modal */}
      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl border border-slate-200">
            <h3 className="text-lg font-bold text-slate-800">Ready to Submit Your Exam?</h3>

            <div className="space-y-2 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700">
              <p>
                <strong>MCQ Questions:</strong> {answeredMcq} of {mcqQuestions.length} answered.
              </p>
              {unansweredMcq > 0 && (
                <p className="font-semibold text-amber-700">
                  ⚠ You have {unansweredMcq} unanswered multiple-choice question{unansweredMcq > 1 ? "s" : ""}.
                  {!data.exam.allowUnanswered && " You must answer every MCQ question before submitting."}
                </p>
              )}
              {essayQuestions.length > 0 && (
                <p className="text-purple-800 font-medium">
                  <strong>Essay Questions:</strong> {essayQuestions.length} question(s) written on your paper.
                </p>
              )}
              {data.attempt.paperCode && (
                <p className="font-mono font-bold text-purple-900">
                  Paper Code: {data.attempt.paperCode}
                </p>
              )}
            </div>

            <p className="text-xs text-slate-500">
              Once you submit, your examination will close and you will hand your physical paper to the supervisor.
            </p>

            {submitError && <p className="rounded-lg bg-red-50 p-2.5 text-xs text-red-700 font-medium">{submitError}</p>}

            <div className="flex gap-2.5 pt-2">
              <button
                className="flex-1 rounded-xl bg-emerald-700 py-2.5 text-sm font-bold text-white shadow hover:bg-emerald-800 disabled:opacity-50 min-h-[44px]"
                disabled={submitting || (!data.exam.allowUnanswered && unansweredMcq > 0)}
                onClick={() => submit(false)}
              >
                {submitting ? "Submitting…" : "Yes, submit exam"}
              </button>
              <button
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                disabled={submitting}
                onClick={() => setConfirming(false)}
              >
                Keep working
              </button>
            </div>
          </div>
        </div>
      )}
      {submitError && !confirming && <p className="rounded bg-red-50 p-3 text-sm text-red-700">{submitError}</p>}
    </div>
  );
}
