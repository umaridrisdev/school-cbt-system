import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { btnCls, btnGhost, Card, Field, inputCls, Notice, useAction } from "../../lib/ui";
import LoginSlips from "../LoginSlips";

type Row = { id: string; username: string; fullName: string; role: string; active: boolean; mustChangePassword: boolean; class: { id: string; name: string } | null };
type Cred = { fullName: string; username: string; temporaryPassword: string; className?: string };

export default function UsersTab() {
  const [users, setUsers] = useState<Row[]>([]);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [filter, setFilter] = useState({ role: "", q: "" });
  const [form, setForm] = useState({ username: "", admissionNumber: "", fullName: "", role: "STUDENT", classId: "" });
  const [creds, setCreds] = useState<Cred[]>([]);
  const [printSlips, setPrintSlips] = useState(false);
  const [importClass, setImportClass] = useState("");
  const [importResult, setImportResult] = useState("");
  const { busy, error, run } = useAction();

  const load = () => {
    const qs = new URLSearchParams();
    if (filter.role) qs.set("role", filter.role);
    if (filter.q) qs.set("q", filter.q);
    return api<Row[]>(`/users?${qs}`).then(setUsers);
  };
  useEffect(() => { api<any[]>("/school/classes").then(setClasses); }, []);
  useEffect(() => { load(); }, [filter.role]);

  const act = (fn: () => Promise<unknown>) => run(fn).then(load);

  async function create() {
    await act(async () => {
      const r = await api<{ user: Row; temporaryPassword: string }>("/users", "POST", {
        ...(form.role === "STUDENT" ? { admissionNumber: form.admissionNumber || undefined } : { username: form.username }), fullName: form.fullName, role: form.role,
        classId: form.role === "STUDENT" && form.classId ? form.classId : undefined,
      });
      setCreds([{ fullName: r.user.fullName, username: r.user.username, temporaryPassword: r.temporaryPassword, className: classes.find(c => c.id === form.classId)?.name }]);
      setForm({ ...form, username: "", admissionNumber: "", fullName: "" });
    });
  }

  async function importCsv(file: File) {
    setImportResult("");
    await act(async () => {
      const csv = await file.text();
      const r = await api<{ created: Cred[]; skipped: { row: number; reason: string }[] }>("/users/import-students", "POST", { csv, classId: importClass });
      setCreds(r.created.map(c => ({ ...c, className: classes.find(item => item.id === importClass)?.name })));
      setImportResult(`Created ${r.created.length} student(s). Skipped ${r.skipped.length}${r.skipped.length ? ": " + r.skipped.map((s) => `row ${s.row} (${s.reason})`).join(", ") : ""}.`);
    });
  }

  async function reset(u: Row) {
    if (!confirm(`Reset password for ${u.fullName}?`)) return;
    await act(async () => {
      const r = await api<{ temporaryPassword: string }>(`/users/${u.id}/reset-password`, "POST");
      setCreds([{ fullName: u.fullName, username: u.username, temporaryPassword: r.temporaryPassword, className: u.class?.name || undefined }]);
    });
  }

  return (
    <div className="space-y-5">
      {error && <Notice kind="error">{error}</Notice>}

      {creds.length > 0 && (
        <Card title="Temporary credentials — shown once" action={<div className="flex gap-2"><button className={btnGhost} onClick={() => setPrintSlips(true)}>Print login slips</button><button className={btnGhost} onClick={() => setCreds([])}>Dismiss</button></div>}>
          <p className="mb-2 text-sm text-slate-600">Give each person their details privately. These cannot be viewed again.</p>
          <p className="mb-2 rounded bg-amber-50 p-2 text-sm font-semibold">These passwords are shown only now. Hand each slip to its student privately.</p>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-slate-500"><th className="py-1">Name</th><th>Username</th><th>Temporary password</th></tr></thead>
            <tbody>{creds.map((c) => <tr key={c.username} className="border-t border-slate-100"><td className="py-1">{c.fullName}</td><td className="font-mono">{c.username}</td><td className="font-mono">{c.temporaryPassword}</td></tr>)}</tbody>
          </table>
        </Card>
      )}
      {printSlips && <LoginSlips slips={creds} className={creds[0]?.className || "Class"} onClose={() => setPrintSlips(false)} />}

      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Add user">
          <div className="space-y-3">
            <Field label="Full name"><input className={inputCls} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              {form.role === "STUDENT" ? <Field label="Admission number (optional)"><input className={inputCls} value={form.admissionNumber} onChange={(e) => setForm({ ...form, admissionNumber: e.target.value })} /></Field> : <Field label="Username"><input className={inputCls} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>}
              <Field label="Role">
                <select className={inputCls} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                  <option value="STUDENT">Student</option><option value="TEACHER">Teacher</option><option value="ADMIN">Administrator</option>
                </select>
              </Field>
            </div>
            {form.role === "STUDENT" && (
              <Field label="Class">
                <select className={inputCls} value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })}>
                  <option value="">No class yet</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
            )}
            <button className={btnCls} disabled={busy || (form.role !== "STUDENT" && form.username.length < 3) || form.fullName.length < 2} onClick={create}>Create user</button>
          </div>
        </Card>
        <Card title="Import students from CSV">
          <p className="mb-3 text-sm text-slate-600">Header row required. Columns: <code>fullName</code> (required) and <code>admissionNumber</code> (optional; used as username). Without an admission number, a username is generated from the student’s name.</p>
          <div className="space-y-3">
            <Field label="Enrol into class">
              <select className={inputCls} value={importClass} onChange={(e) => setImportClass(e.target.value)}>
                <option value="">Select class…</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <input type="file" accept=".csv,text/csv" disabled={!importClass || busy} className="block w-full text-sm" onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = ""; }} />
            {importResult && <Notice kind="ok">{importResult}</Notice>}
          </div>
        </Card>
      </div>

      <Card title="Users">
        <div className="mb-3 flex flex-wrap gap-2">
          <select className={`${inputCls} !w-40`} value={filter.role} onChange={(e) => setFilter({ ...filter, role: e.target.value })}>
            <option value="">All roles</option><option value="ADMIN">Administrators</option><option value="TEACHER">Teachers</option><option value="STUDENT">Students</option>
          </select>
          <input className={`${inputCls} !w-56`} placeholder="Search name or username" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} onKeyDown={(e) => e.key === "Enter" && load()} />
          <button className={btnGhost} onClick={load}>Search</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-slate-500"><th className="py-1">Name</th><th>Username</th><th>Role</th><th>Class</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t border-slate-100">
                  <td className="py-2">{u.fullName}</td>
                  <td className="font-mono">{u.username}</td>
                  <td>{u.role.toLowerCase()}</td>
                  <td>{u.class?.name ?? (u.role === "STUDENT" ? <span className="text-amber-600">none</span> : "—")}</td>
                  <td>{u.active ? "Active" : <span className="text-red-600">Disabled</span>}</td>
                  <td className="space-x-1 whitespace-nowrap text-right">
                    {u.role === "STUDENT" && (
                      <select className="rounded border border-slate-300 px-1 py-1 text-xs" value="" onChange={(e) => e.target.value && act(() => api("/users/enrol", "POST", { studentId: u.id, classId: e.target.value }))}>
                        <option value="">Move to…</option>
                        {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    )}
                    <button className={btnGhost} onClick={() => reset(u)}>Reset password</button>
                    <button className={btnGhost} onClick={() => act(() => api(`/users/${u.id}`, "PATCH", { active: !u.active }))}>{u.active ? "Disable" : "Enable"}</button>
                  </td>
                </tr>
              ))}
              {users.length === 0 && <tr><td colSpan={6} className="py-3 text-slate-500">No users found.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
