import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { btnCls, btnGhost, Card, Field, inputCls, Notice, useAction } from "../../lib/ui";

type PendingStudent = {
  attemptId: string;
  studentName: string;
  username: string;
  paperCode: string | null;
  markedCount: number;
  totalEssays: number;
};

type SearchResult = {
  attemptId: string;
  studentName: string;
  username: string;
  paperCode: string | null;
  className: string;
  objectiveScore: number;
  totalScore: number;
  status: "MARKED" | "PENDING";
};

type EssayQuestion = {
  examQuestionId: string;
  index: number;
  text: string;
  marks: number;
  score: number | null;
  markedBy: string | null;
  markedAt: string | null;
};

type AttemptDetail = {
  id: string;
  studentName: string;
  username: string;
  paperCode: string | null;
  objectiveScore: number;
  totalMarks: number;
};

export default function EssayMarkingPage({ examId, onBack }: { examId: string; onBack: () => void }) {
  const [exam, setExam] = useState<any>(null);
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [pending, setPending] = useState<PendingStudent[]>([]);
  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null);
  const [attemptDetail, setAttemptDetail] = useState<AttemptDetail | null>(null);
  const [questions, setQuestions] = useState<EssayQuestion[]>([]);
  const [scores, setScores] = useState<Record<string, number | "">>({});
  const [saveMsg, setSaveMsg] = useState("");
  const { busy, error, setError, run } = useAction();

  const loadPending = async () => {
    try {
      const res = await api<{ pendingCount: number; pending: PendingStudent[] }>(`/exams/${examId}/essays/pending`);
      setPending(res.pending);
    } catch {}
  };

  useEffect(() => {
    api(`/exams/${examId}`).then(setExam);
    loadPending();
  }, [examId]);

  useEffect(() => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api<{ results: SearchResult[] }>(`/exams/${examId}/essays/search?q=${encodeURIComponent(query.trim())}`);
        setSearchResults(res.results);
      } catch {}
    }, 250);
    return () => clearTimeout(timer);
  }, [query, examId]);

  const openStudent = async (attemptId: string) => {
    setSaveMsg("");
    setError("");
    setSelectedAttemptId(attemptId);
    try {
      const res = await api<{ attempt: AttemptDetail; questions: EssayQuestion[] }>(`/exams/${examId}/attempts/${attemptId}/essays`);
      setAttemptDetail(res.attempt);
      setQuestions(res.questions);
      const initialScores: Record<string, number | ""> = {};

      for (const q of res.questions) {
        initialScores[q.examQuestionId] = q.score !== null ? q.score : "";

      }
      setScores(initialScores);
    } catch (e: any) {
      setError(e.message || "Failed to load essay details");
    }
  };

  const saveScores = async (andNext = false): Promise<boolean> => {
    if (!selectedAttemptId || !attemptDetail) return false;
    setSaveMsg("");
    setError("");

    // Validate all scores
    for (const q of questions) {
      const val = scores[q.examQuestionId];
      if (val === "" || typeof val !== "number" || isNaN(val)) {
        setError(`Please enter a score for Essay Question ${q.index} (0 to ${q.marks} marks).`);
        return false;
      }
      if (val < 0 || val > q.marks) {
        setError("Mark is out of range.");
        return false;
      }
      if ((val * 2) % 1 !== 0) {
        setError(`Score for Question ${q.index} must be in steps of 0.5 (e.g. 0, 0.5, 1, 1.5).`);
        return false;
      }
    }

    const ok = await run(async () => {
      for (const q of questions) {
        await api(`/exams/${examId}/attempts/${selectedAttemptId}/essays/${q.examQuestionId}`, "POST", {
          score: Number(scores[q.examQuestionId]),
        });
      }
      return true;
    });

    if (ok) {
      setSaveMsg(`Saved marks for ${attemptDetail.studentName} (${attemptDetail.paperCode || attemptDetail.username}).`);
      await loadPending();

      if (andNext) {
        // Find next pending attempt
        const updatedPending = pending.filter((p) => p.attemptId !== selectedAttemptId);
        if (updatedPending.length > 0) {
          openStudent(updatedPending[0].attemptId);
        } else {
          setSelectedAttemptId(null);
          setAttemptDetail(null);
        }
      }
      return true;
    }
    return false;
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <button className={btnGhost} onClick={onBack}>← Back to exam</button>
        {exam && (
          <span className="text-sm font-medium text-slate-700">
            {exam.title} · <span className="text-purple-700 font-semibold">Essay Marking</span>
          </span>
        )}
      </div>

      {error && <Notice kind="error">{error}</Notice>}
      {saveMsg && <Notice kind="ok">{saveMsg}</Notice>}

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        {/* Left Side: Student Search and Question Grading Card */}
        <div className="space-y-5">
          <Card title="Find Student Paper">
            <p className="mb-2 text-xs text-slate-500">
              Search by the 5-character <strong>Paper Code</strong> written on the physical script, or by student name or username.
            </p>
            <div className="relative">
              <input
                className={`${inputCls} text-base py-2.5 font-medium tracking-wide`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type Paper Code (e.g. 7K2M9) or student name..."
                autoFocus
              />
              {query && (
                <button
                  className="absolute right-3 top-2.5 text-xs text-slate-400 hover:text-slate-600"
                  onClick={() => setQuery("")}
                >
                  Clear
                </button>
              )}
            </div>

            {searchResults.length > 0 && (
              <div className="mt-3 divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
                {searchResults.map((r) => (
                  <div
                    key={r.attemptId}
                    onClick={() => openStudent(r.attemptId)}
                    className={`flex items-center justify-between p-3 cursor-pointer transition hover:bg-slate-50 ${selectedAttemptId === r.attemptId ? "bg-purple-50" : ""}`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-800">{r.studentName}</span>
                        <span className="text-xs text-slate-400">({r.username})</span>
                        <span className="text-xs text-slate-500">· {r.className}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        Paper Code: <span className="font-mono font-bold text-purple-700">{r.paperCode || "—"}</span> · Objective score: {r.objectiveScore}
                      </div>
                    </div>
                    <div>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${r.status === "MARKED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                        {r.status === "MARKED" ? "Marked" : "Essay Pending"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {attemptDetail && (
            <Card
              title={
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-base font-bold text-slate-800">{attemptDetail.studentName}</span>
                    <span className="ml-2 text-sm text-slate-500">({attemptDetail.username})</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded bg-purple-100 px-3 py-1 font-mono text-sm font-bold text-purple-800">
                      Code: {attemptDetail.paperCode || "NONE"}
                    </span>
                    <span className="text-xs text-slate-500">
                      Objective: <strong>{attemptDetail.objectiveScore}</strong> / {attemptDetail.totalMarks}
                    </span>
                  </div>
                </div>
              }
            >
              <div className="space-y-6">
                {questions.map((q) => (
                  <div key={q.examQuestionId} className="rounded-lg border border-slate-200 bg-slate-50/50 p-4">
                    <div className="mb-2 flex items-center justify-between text-sm">
                      <span className="font-bold text-slate-700">Question {q.index}</span>
                    </div>
                    <p className="mb-4 whitespace-pre-wrap text-sm text-slate-800 font-medium">{q.text}</p>

                    <div className="max-w-xs">
                      <Field label="Enter mark">
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          className={`${inputCls} font-bold text-base`}
                          value={scores[q.examQuestionId] ?? ""}
                          onChange={(e) => {
                            const val = e.target.value === "" ? "" : Number(e.target.value);
                            setScores({ ...scores, [q.examQuestionId]: val });
                          }}
                        />
                      </Field>
                    </div>

                    {q.markedBy && (
                      <p className="mt-2 text-xs text-slate-400">
                        Last marked by {q.markedBy} on {new Date(q.markedAt!).toLocaleString()}
                      </p>
                    )}
                  </div>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                  <div className="flex gap-2">
                    <button className={btnCls} disabled={busy} onClick={() => saveScores(false)}>
                      Save marks
                    </button>
                    <button
                      className="rounded-md border border-purple-600 bg-purple-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-purple-700 disabled:opacity-50"
                      disabled={busy}
                      onClick={() => saveScores(true)}
                    >
                      Save and next pending →
                    </button>
                  </div>
                  <button
                    className={btnGhost}
                    onClick={() => {
                      setSelectedAttemptId(null);
                      setAttemptDetail(null);
                    }}
                  >
                    Close
                  </button>
                </div>
              </div>
            </Card>
          )}
        </div>

        {/* Right Side: Pending List */}
        <div>
          <Card title={`Pending Essay Marking (${pending.length})`}>
            {pending.length === 0 ? (
              <p className="text-sm text-emerald-700">All student essay papers have been marked!</p>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto text-sm">
                {pending.map((p) => (
                  <li
                    key={p.attemptId}
                    onClick={() => openStudent(p.attemptId)}
                    className={`p-2.5 cursor-pointer rounded-md transition hover:bg-slate-50 flex items-center justify-between ${selectedAttemptId === p.attemptId ? "bg-purple-50 font-medium" : ""}`}
                  >
                    <div>
                      <p className="font-semibold text-slate-800">{p.studentName}</p>
                      <p className="text-xs text-slate-500 font-mono">
                        Code: <span className="font-bold text-purple-700">{p.paperCode || "—"}</span> ({p.username})
                      </p>
                    </div>
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                      {p.markedCount}/{p.totalEssays} marked
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
