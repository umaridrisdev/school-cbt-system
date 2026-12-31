import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { btnCls, btnGhost, Card, Field, inputCls, Notice, useAction } from "../../lib/ui";

type Term = { id: string; name: string; isCurrent: boolean };
type Sess = { id: string; name: string; isCurrent: boolean; terms: Term[] };

export default function AcademicTab() {
  const [sessions, setSessions] = useState<Sess[]>([]);
  const [name, setName] = useState("");
  const [termName, setTermName] = useState("First Term");
  const [termSession, setTermSession] = useState("");
  const { busy, error, run } = useAction();

  const load = () => api<Sess[]>("/school/sessions").then((s) => { setSessions(s); setTermSession((c) => c || s[0]?.id || ""); });
  useEffect(() => { load(); }, []);

  const act = (fn: () => Promise<unknown>) => run(fn).then(load);

  return (
    <div className="space-y-5">
      {error && <Notice kind="error">{error}</Notice>}
      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Add academic session">
          <div className="flex items-end gap-2">
            <div className="flex-1"><Field label="Name (e.g. 2026/2027)"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field></div>
            <button className={btnCls} disabled={busy || name.length < 4} onClick={() => act(async () => { await api("/school/sessions", "POST", { name, isCurrent: sessions.length === 0 }); setName(""); })}>Add</button>
          </div>
        </Card>
        <Card title="Add term">
          <div className="flex items-end gap-2">
            <div className="flex-1"><Field label="Session"><select className={inputCls} value={termSession} onChange={(e) => setTermSession(e.target.value)}>{sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field></div>
            <div className="flex-1"><Field label="Term"><input className={inputCls} value={termName} onChange={(e) => setTermName(e.target.value)} /></Field></div>
            <button className={btnCls} disabled={busy || !termSession} onClick={() => act(() => api("/school/terms", "POST", { name: termName, academicSessionId: termSession }))}>Add</button>
          </div>
        </Card>
      </div>
      <Card title="Sessions and terms">
        {sessions.length === 0 && <p className="text-sm text-slate-500">No sessions yet. Add one above; the first becomes current.</p>}
        <ul className="space-y-4">
          {sessions.map((s) => (
            <li key={s.id}>
              <div className="flex items-center gap-3">
                <span className="font-medium">{s.name}</span>
                {s.isCurrent ? <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">Current</span> : <button className={btnGhost} onClick={() => act(() => api(`/school/sessions/${s.id}/make-current`, "POST"))}>Make current</button>}
              </div>
              <ul className="ml-4 mt-2 space-y-1">
                {s.terms.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 text-sm">
                    {t.name}
                    {t.isCurrent ? <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">Current</span> : <button className={btnGhost} onClick={() => act(() => api(`/school/terms/${t.id}/make-current`, "POST"))}>Make current</button>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
