import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { btnCls, btnGhost, Card, Field, inputCls, Notice, useAction } from "../../lib/ui";

type Opt = { text: string; isCorrect: boolean };
type Question = { id: string; type?: "MCQ" | "ESSAY"; text: string; marks: number; imagePath?: string | null; topic?: string | null; difficulty: string; explanation?: string | null; options: (Opt & { id: string })[] };
type Bank = { id: string; name: string; subject: { id: string; name: string }; owner: { fullName: string }; _count: { questions: number } };

const blank = () => ({ type: "MCQ" as "MCQ" | "ESSAY", text: "", marks: 1, topic: "", difficulty: "MEDIUM", explanation: "", options: [0, 1, 2, 3].map(() => ({ text: "", isCorrect: false })) as Opt[] });

export default function BanksTab() {
  const [banks, setBanks] = useState<Bank[]>([]);
  const [subjects, setSubjects] = useState<{ id: string; name: string }[]>([]);
  const [newBank, setNewBank] = useState({ name: "", subjectId: "" });
  const [open, setOpen] = useState<Bank | null>(null);
  const { busy, error, run } = useAction();

  const load = () => api<Bank[]>("/banks").then(setBanks);
  useEffect(() => {
    load();
    api("/teaching/options").then((o) => setSubjects(o.subjects));
  }, []);

  if (open) return <BankDetail bank={open} onBack={() => { setOpen(null); load(); }} />;

  return (
    <div className="space-y-5">
      {error && <Notice kind="error">{error}</Notice>}
      <Card title="New question bank">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1"><Field label="Name"><input className={inputCls} value={newBank.name} onChange={(e) => setNewBank({ ...newBank, name: e.target.value })} placeholder="e.g. JSS1 Mathematics" /></Field></div>
          <div className="min-w-48"><Field label="Subject">
            <select className={inputCls} value={newBank.subjectId} onChange={(e) => setNewBank({ ...newBank, subjectId: e.target.value })}>
              <option value="">Select…</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></Field></div>
          <button className={btnCls} disabled={busy || newBank.name.length < 2 || !newBank.subjectId} onClick={() => run(async () => { await api("/banks", "POST", newBank); setNewBank({ name: "", subjectId: "" }); }).then(load)}>Create</button>
        </div>
        {subjects.length === 0 && <p className="mt-3 text-sm text-amber-700">You have no subjects yet. Ask an administrator to assign you to a class and subject.</p>}
      </Card>
      <Card title="Question banks">
        <ul className="divide-y divide-slate-100 text-sm">
          {banks.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 py-2">
              <span><strong>{b.name}</strong> <span className="text-slate-500">· {b.subject.name} · {b._count.questions} questions · {b.owner.fullName}</span></span>
              <span className="space-x-1">
                <button className={btnGhost} onClick={() => setOpen(b)}>Open</button>
                <button className={btnGhost} onClick={() => confirm(`Hide "${b.name}" from question bank lists? Its questions and test history will be kept.`) && run(() => api(`/banks/${b.id}/archive`, "POST")).then(load)}>Hide bank</button>
                <button className={btnGhost} onClick={() => confirm(`Delete "${b.name}" and its unused questions?`) && run(() => api(`/banks/${b.id}`, "DELETE")).then(load)}>Delete</button>
              </span>
            </li>
          ))}
          {banks.length === 0 && <li className="py-2 text-slate-500">No question banks yet.</li>}
        </ul>
      </Card>
    </div>
  );
}

function BankDetail({ bank, onBack }: { bank: Bank; onBack: () => void }) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [form, setForm] = useState(blank());
  const [editing, setEditing] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const { busy, error, run } = useAction();

  const load = () => api<{ questions: Question[] }>(`/banks/${bank.id}/questions`).then((r) => setQuestions(r.questions));
  useEffect(() => { load(); }, []);

  const body = () => ({
    type: form.type,
    text: form.text,
    marks: Number(form.marks),
    topic: form.topic || null,
    difficulty: form.difficulty,
    explanation: form.explanation || null,
    options: form.type === "ESSAY" ? [] : form.options.filter((o) => o.text.trim()),
  });
  const setOpt = (i: number, patch: Partial<Opt>) => setForm({ ...form, options: form.options.map((o, j) => (i === j ? { ...o, ...patch } : o)) });

  async function save() {
    const ok = await run(async () => {
      if (editing) await api(`/questions/${editing}`, "PUT", body());
      else await api(`/banks/${bank.id}/questions`, "POST", body());
      return true;
    });
    if (ok) { setForm(blank()); setEditing(null); load(); }
  }

  function edit(q: Question) {
    setEditing(q.id);
    setForm({
      type: q.type ?? "MCQ",
      text: q.text,
      marks: q.marks,
      topic: q.topic ?? "",
      difficulty: q.difficulty,
      explanation: q.explanation ?? "",
      options: [...(q.options || []).map((o) => ({ text: o.text, isCorrect: o.isCorrect })), ...Array(Math.max(0, 4 - (q.options || []).length)).fill(null).map(() => ({ text: "", isCorrect: false }))],
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function importCsv(file: File) {
    setMsg("");
    const r = await run(async () => api<{ created: number; skipped: { row: number; reason: string }[] }>(`/banks/${bank.id}/import`, "POST", { csv: await file.text() }));
    if (r) { setMsg(`Imported ${r.created} question(s). Skipped ${r.skipped.length}${r.skipped.length ? ": " + r.skipped.map((s) => `row ${s.row} (${s.reason})`).join(", ") : ""}.`); load(); }
  }

  return (
    <div className="space-y-5">
      <button className={btnGhost} onClick={onBack}>← Back to banks</button>
      <h2 className="text-lg font-semibold">{bank.name} <span className="text-sm font-normal text-slate-500">· {bank.subject.name}</span></h2>
      {error && <Notice kind="error">{error}</Notice>}

      <Card title={editing ? "Edit question" : "Add question"}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-6 rounded-md bg-slate-50 p-2.5 text-sm font-medium">
            <span className="text-slate-700">Question type:</span>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="qType" checked={form.type === "MCQ"} onChange={() => setForm({ ...form, type: "MCQ" })} />
              Multiple choice
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="qType" checked={form.type === "ESSAY"} onChange={() => setForm({ ...form, type: "ESSAY" })} />
              Essay (student writes on paper)
            </label>
          </div>

          <Field label="Question"><textarea className={inputCls} rows={3} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder="Enter question text here..." /></Field>

          {form.type === "MCQ" ? (
            <div className="space-y-2">
              <span className="block text-sm font-medium text-slate-700">Options — select the correct one</span>
              {form.options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input type="radio" name="correct" checked={o.isCorrect} onChange={() => setForm({ ...form, options: form.options.map((x, j) => ({ ...x, isCorrect: i === j })) })} />
                  <span className="w-5 text-sm text-slate-500">{String.fromCharCode(65 + i)}</span>
                  <input className={inputCls} value={o.text} onChange={(e) => setOpt(i, { text: e.target.value })} />
                </div>
              ))}
              {form.options.length < 6 && <button className={btnGhost} onClick={() => setForm({ ...form, options: [...form.options, { text: "", isCorrect: false }] })}>+ Add option</button>}
            </div>
          ) : (
            <div className="rounded-md border border-purple-200 bg-purple-50 p-3 text-xs text-purple-900">
              <p className="font-semibold mb-0.5">Essay question</p>
              Students will view this prompt on their screens and write their answers on physical paper. During the exam, a unique 5-character Paper Code will be assigned to each student to write on their paper. Essay answers are marked manually by teachers.
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <Field label="Marks"><input className={inputCls} type="number" min={1} value={form.marks} onChange={(e) => setForm({ ...form, marks: Number(e.target.value) })} /></Field>
            <Field label="Topic"><input className={inputCls} value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} /></Field>
            <Field label="Difficulty"><select className={inputCls} value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })}><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="HARD">Hard</option></select></Field>
          </div>
          <div className="space-x-2">
            <button className={btnCls} disabled={busy || form.text.length < 3} onClick={save}>{editing ? "Save changes" : "Add question"}</button>
            {editing && <button className={btnGhost} onClick={() => { setEditing(null); setForm(blank()); }}>Cancel</button>}
          </div>
        </div>
      </Card>

      <Card title="Import from CSV">
        <p className="mb-2 text-sm text-slate-600">Header row: <code>question, optionA, optionB, optionC, optionD, correct, marks, topic, difficulty</code>. <code>correct</code> is a letter (A–F).</p>
        <input type="file" accept=".csv,text/csv" disabled={busy} className="text-sm" onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = ""; }} />
        {msg && <div className="mt-2"><Notice kind="ok">{msg}</Notice></div>}
      </Card>

      <Card title={`Questions (${questions.length})`}>
        <ol className="space-y-4">
          {questions.map((q, n) => (
            <li key={q.id} className="text-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="font-medium">
                    {n + 1}. <span className={`mr-1.5 rounded px-1.5 py-0.5 text-xs font-semibold ${q.type === "ESSAY" ? "bg-purple-100 text-purple-800" : "bg-blue-100 text-blue-800"}`}>{q.type === "ESSAY" ? "Essay" : "MCQ"}</span> {q.text} <span className="font-normal text-slate-400">({q.marks} mark{q.marks > 1 ? "s" : ""}{q.topic ? ` · ${q.topic}` : ""})</span>
                  </p>
                  {q.imagePath ? (
                    <div className="flex items-center gap-2 pt-1">
                      <img src={`/api/questions/images/${q.imagePath}`} alt="figure" className="h-20 max-w-xs object-contain rounded border border-slate-200 bg-white" />
                      <button className="text-xs text-red-600 hover:underline" onClick={() => confirm("Remove image?") && run(() => api(`/questions/${q.id}/image`, "DELETE")).then(load)}>Remove image</button>
                    </div>
                  ) : (
                    <label className="inline-block cursor-pointer text-xs text-emerald-700 hover:underline">
                      + Attach diagram / image
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const r = new FileReader();
                        r.onload = () => run(() => api(`/questions/${q.id}/image`, "POST", { data: r.result })).then(load);
                        r.readAsDataURL(f);
                        e.target.value = "";
                      }} />
                    </label>
                  )}
                </div>
                <span className="space-x-1 whitespace-nowrap">
                  <button className={btnGhost} onClick={() => edit(q)}>Edit</button>
                  <button className={btnGhost} onClick={() => confirm("Delete this question?") && run(() => api(`/questions/${q.id}`, "DELETE")).then(load)}>Delete</button>
                </span>
              </div>
              <ul className="ml-5 mt-1">
                {q.options.map((o, i) => <li key={o.id} className={o.isCorrect ? "font-medium text-emerald-700" : "text-slate-600"}>{String.fromCharCode(65 + i)}. {o.text}{o.isCorrect && " ✓"}</li>)}
              </ul>
            </li>
          ))}
          {questions.length === 0 && <li className="text-sm text-slate-500">No questions yet.</li>}
        </ol>
      </Card>
    </div>
  );
}
