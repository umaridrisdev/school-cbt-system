import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { btnCls, btnGhost, Card, inputCls, Notice, useAction } from "../../lib/ui";
import LoginSlips, { type LoginSlip } from "../LoginSlips";

type Student = { id: string; fullName: string; username: string; active: boolean; lastLoginAt: string | null; class: { id: string; name: string } | null };
export default function PeopleTab({ admin = false }: { admin?: boolean }) {
  const [q, setQ] = useState(""); const [classId, setClassId] = useState("");
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [rows, setRows] = useState<Student[]>([]); const [slips, setSlips] = useState<LoginSlip[] | null>(null); const [slipClass, setSlipClass] = useState("");
  const [printRows, setPrintRows] = useState<Student[] | null>(null);
  const { error, run } = useAction();
  useEffect(() => { api<any[]>("/school/classes").then(setClasses).catch(() => {}); }, []);
  const load = async () => { const qs = new URLSearchParams(); if (q.trim()) qs.set("q", q.trim()); if (classId) qs.set("classId", classId); await run(async () => setRows(await api<Student[]>(`/people/students?${qs}`))); };
  const searchParams = () => { const qs = new URLSearchParams(); if (q.trim()) qs.set("q", q.trim()); if (classId) qs.set("classId", classId); return qs; };
  const printFilteredRoster = async () => {
    const qs = searchParams();
    if (admin) qs.set("all", "1");
    const result = await run(() => api<Student[]>(`/people/students?${qs}`));
    if (result) { setPrintRows(result); window.setTimeout(() => window.print(), 150); }
  };
  useEffect(() => { void load(); }, [classId]);
  const give = async (s: Student) => { await run(async () => { const r = await api<LoginSlip>(`/people/students/${s.id}/give-login`, "POST"); setSlipClass(r.className || s.class?.name || "Class"); setSlips([r]); }); };
  const disable = async (s: Student) => { if (!confirm(`Disable ${s.fullName}? They will no longer be able to sign in.`)) return; await run(async () => { await api(`/people/students/${s.id}/disable`, "POST"); await load(); }); };
  return <div className="space-y-4">
    {error && <Notice kind="error">{error}</Notice>}
    <Card title="Find a student"><div className="grid gap-3 sm:grid-cols-[1fr_14rem_auto]">
      <input className={inputCls} aria-label="Find a student" placeholder="Name, admission number, or username" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === "Enter" && void load()} />
      <select className={inputCls} aria-label="Filter by class" value={classId} onChange={e => setClassId(e.target.value)}><option value="">All classes</option>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <button className={btnCls} onClick={() => void load()}>Search</button>
    </div><div className="mt-3 flex flex-wrap gap-2 print:hidden"><button type="button" className={btnGhost} disabled={!!error} onClick={() => void printFilteredRoster()}>Print filtered student list</button>{admin && <a className={btnGhost} href={`/api/users/export-students?${searchParams()}`} download>Download filtered roster CSV</a>}</div>{admin && <p className="mt-2 text-xs text-slate-500 print:hidden">CSV includes student name, admission number, current class and account status. It does not include passwords or exam answers.</p>}</Card>
    <div className="grid gap-3 md:grid-cols-2 print:hidden">{rows.map(s => <Card key={s.id} title={s.fullName} action={<span className={`text-sm ${s.active ? "text-emerald-700" : "text-red-700"}`}>{s.active ? "Active" : "Disabled"}</span>}>
      <p className="text-sm">Class: {s.class?.name || "Unassigned"}</p><p className="text-sm">Username: <span className="font-mono">{s.username}</span></p><p className="mb-3 text-sm">{s.lastLoginAt ? `Last signed in ${new Date(s.lastLoginAt).toLocaleString()}` : "Never signed in"}</p>
      <div className="flex flex-wrap gap-2"><button className={btnCls} disabled={!s.active} onClick={() => void give(s)}>Give new login details</button>{s.active && <button className={btnGhost} onClick={() => void disable(s)}>Disable</button>}</div>
    </Card>)}</div>
    {rows.length === 0 && <p className="text-sm text-slate-500">No students found.</p>}
    {printRows && <section className="hidden print:block"><h1 className="mb-1 text-center text-xl font-bold">Student List</h1><p className="mb-4 text-center">{classId ? classes.find((item) => item.id === classId)?.name : "All current classes"}{q.trim() ? ` · Search: ${q.trim()}` : ""}</p><table className="w-full border-collapse text-sm"><thead><tr><th className="border p-2">#</th><th className="border p-2 text-left">Student name</th><th className="border p-2 text-left">Admission number</th><th className="border p-2 text-left">Class</th><th className="border p-2">Status</th></tr></thead><tbody>{printRows.map((student, i) => <tr key={student.id}><td className="border p-2">{i + 1}</td><td className="border p-2">{student.fullName}</td><td className="border p-2">{student.username}</td><td className="border p-2">{student.class?.name ?? "—"}</td><td className="border p-2">{student.active ? "Active" : "Disabled"}</td></tr>)}</tbody></table><p className="mt-2 text-xs">{printRows.length} student record(s)</p></section>}
    {slips && <LoginSlips slips={slips} className={slipClass} onClose={() => setSlips(null)} />}
  </div>;
}
