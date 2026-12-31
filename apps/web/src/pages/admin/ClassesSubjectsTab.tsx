import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { btnCls, btnGhost, Card, Field, inputCls, Notice, useAction } from "../../lib/ui";
import LoginSlips, { type LoginSlip } from "../LoginSlips";

type Cls = { id: string; name: string; level?: string | null; _count: { enrollments: number } };
type Subj = { id: string; name: string; code?: string | null };
type Assign = { id: string; teacher: { fullName: string }; class: { name: string }; subject: { name: string } };

export default function ClassesSubjectsTab() {
  const [classes, setClasses] = useState<Cls[]>([]);
  const [subjects, setSubjects] = useState<Subj[]>([]);
  const [teachers, setTeachers] = useState<{ id: string; fullName: string }[]>([]);
  const [assigns, setAssigns] = useState<Assign[]>([]);
  const [cName, setCName] = useState("");
  const [sName, setSName] = useState("");
  const [sCode, setSCode] = useState("");
  const [classImportResult, setClassImportResult] = useState("");
  const [subjectImportResult, setSubjectImportResult] = useState("");
  const [a, setA] = useState({ teacherId: "", classId: "", subjectId: "" });
  const [resetSlips, setResetSlips] = useState<{ className: string; slips: LoginSlip[] } | null>(null);
  const { busy, error, run } = useAction();

  const load = async () => {
    const [c, s, t, as] = await Promise.all([
      api<Cls[]>("/school/classes"),
      api<Subj[]>("/school/subjects"),
      api<any[]>("/users?role=TEACHER"),
      api<Assign[]>("/school/teacher-assignments"),
    ]);
    setClasses(c); setSubjects(s); setTeachers(t.filter((x) => x.active)); setAssigns(as);
  };
  useEffect(() => { load(); }, []);
  const act = (fn: () => Promise<unknown>) => run(fn).then(load);

  async function importSubjects(file: File) {
    setSubjectImportResult("");
    await act(async () => {
      const csv = await file.text();
      const result = await api<{ created: Subj[]; skipped: { row: number; reason: string }[] }>("/school/subjects/import", "POST", { csv });
      setSubjectImportResult(`Imported ${result.created.length} subject(s). Skipped ${result.skipped.length}${result.skipped.length ? `: ${result.skipped.map((item) => `row ${item.row} (${item.reason})`).join(", ")}` : "."}`);
    });
  }

  async function importClasses(file: File) {
    setClassImportResult("");
    await act(async () => {
      const csv = await file.text();
      const result = await api<{ created: Cls[]; skipped: { row: number; reason: string }[] }>("/school/classes/import", "POST", { csv });
      setClassImportResult(`Imported ${result.created.length} class(es). Skipped ${result.skipped.length}${result.skipped.length ? `: ${result.skipped.map((item) => `row ${item.row} (${item.reason})`).join(", ")}` : "."}`);
    });
  }

  return (
    <div className="space-y-5">
      {error && <Notice kind="error">{error}</Notice>}
      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Classes">
          <div className="mb-3 flex items-end gap-2">
            <div className="flex-1"><Field label="New class (e.g. JSS 1A)"><input className={inputCls} value={cName} onChange={(e) => setCName(e.target.value)} /></Field></div>
            <button className={btnCls} disabled={busy || !cName} onClick={() => act(async () => { await api("/school/classes", "POST", { name: cName }); setCName(""); })}>Add</button>
          </div>
          <div className="mb-4 border-b border-slate-200 pb-4">
            <h3 className="mb-1 text-sm font-semibold text-slate-800">Upload class list</h3>
            <p className="mb-2 text-xs text-slate-600">Choose a CSV with a header row: <code>class</code> or <code>name</code>. Existing class names are skipped.</p>
            <input type="file" accept=".csv,text/csv" disabled={busy} aria-label="Upload class list CSV" className="block w-full text-sm" onChange={(e) => { const file = e.target.files?.[0]; if (file) importClasses(file); e.target.value = ""; }} />
            {classImportResult && <p className="mt-2 text-xs text-emerald-800">{classImportResult}</p>}
          </div>
          <ul className="divide-y divide-slate-100 text-sm">
            {classes.map((c) => (
              <li key={c.id} className="flex items-center justify-between py-2">
                <span>{c.name} <span className="text-slate-400">· {c._count.enrollments} enrolled</span></span>
                <div className="flex gap-1"><button className={btnGhost} onClick={async () => { if (!confirm(`Reset login details for every student in ${c.name}? This ends their current sessions.`)) return; const result = await run(() => api<{ className: string; created: LoginSlip[] }>(`/people/classes/${c.id}/reset-logins`, "POST")); if (result) setResetSlips({ className: result.className, slips: result.created }); }}>Reset logins</button><button className={btnGhost} onClick={() => confirm(`Delete ${c.name}?`) && act(() => api(`/school/classes/${c.id}`, "DELETE"))}>Delete</button></div>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Subjects">
          <div className="mb-3 flex items-end gap-2">
            <div className="flex-1"><Field label="Subject"><input className={inputCls} value={sName} onChange={(e) => setSName(e.target.value)} /></Field></div>
            <div className="w-24"><Field label="Code"><input className={inputCls} value={sCode} onChange={(e) => setSCode(e.target.value)} /></Field></div>
            <button className={btnCls} disabled={busy || sName.length < 2} onClick={() => act(async () => { await api("/school/subjects", "POST", { name: sName, code: sCode || null }); setSName(""); setSCode(""); })}>Add</button>
          </div>
          <div className="mb-4 border-b border-slate-200 pb-4">
            <h3 className="mb-1 text-sm font-semibold text-slate-800">Upload subject list</h3>
            <p className="mb-2 text-xs text-slate-600">Choose a CSV with a header row: <code>subject,code</code> (or <code>name,code</code>). Existing names or codes are skipped.</p>
            <input type="file" accept=".csv,text/csv" disabled={busy} aria-label="Upload subject list CSV" className="block w-full text-sm" onChange={(e) => { const file = e.target.files?.[0]; if (file) importSubjects(file); e.target.value = ""; }} />
            {subjectImportResult && <p className="mt-2 text-xs text-emerald-800">{subjectImportResult}</p>}
          </div>
          <ul className="divide-y divide-slate-100 text-sm">
            {subjects.map((s) => (
              <li key={s.id} className="flex items-center justify-between py-2">
                <span>{s.name} {s.code && <span className="text-slate-400">· {s.code}</span>}</span>
                <button className={btnGhost} onClick={() => confirm(`Delete ${s.name}?`) && act(() => api(`/school/subjects/${s.id}`, "DELETE"))}>Delete</button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Card title="Teacher assignments">
        <div className="mb-3 grid gap-2 sm:grid-cols-4 sm:items-end">
          {(["teacherId", "classId", "subjectId"] as const).map((k) => {
            const opts = k === "teacherId" ? teachers.map((t) => [t.id, t.fullName]) : k === "classId" ? classes.map((c) => [c.id, c.name]) : subjects.map((s) => [s.id, s.name]);
            return (
              <Field key={k} label={k === "teacherId" ? "Teacher" : k === "classId" ? "Class" : "Subject"}>
                <select className={inputCls} value={a[k]} onChange={(e) => setA({ ...a, [k]: e.target.value })}>
                  <option value="">Select…</option>
                  {opts.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </Field>
            );
          })}
          <button className={btnCls} disabled={busy || !a.teacherId || !a.classId || !a.subjectId} onClick={() => act(() => api("/school/teacher-assignments", "POST", a))}>Assign</button>
        </div>
        <ul className="divide-y divide-slate-100 text-sm">
          {assigns.map((x) => (
            <li key={x.id} className="flex items-center justify-between py-2">
              <span>{x.teacher.fullName} — {x.subject.name} ({x.class.name})</span>
              <button className={btnGhost} onClick={() => act(() => api(`/school/teacher-assignments/${x.id}`, "DELETE"))}>Remove</button>
            </li>
          ))}
          {assigns.length === 0 && <li className="py-2 text-slate-500">No assignments yet.</li>}
        </ul>
      </Card>
      {resetSlips && <LoginSlips slips={resetSlips.slips} className={resetSlips.className} onClose={() => setResetSlips(null)} />}
    </div>
  );
}
