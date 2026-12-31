import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { btnCls, Card, Field, inputCls, Notice, useAction } from "../../lib/ui";

type Grade = { grade: string; min: number; remark: string };

export default function SchoolTab() {
  const [s, setS] = useState<any>(null);
  const [saved, setSaved] = useState(false);
  const [logoVersion, setLogoVersion] = useState(0);
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    api("/school/settings").then((res: any) => {
      setS(res);
      if (res?.logoVersion) setLogoVersion(res.logoVersion);
    });
  }, []);

  if (!s) return <p className="text-slate-500">Loading…</p>;

  const set = (k: string, v: unknown) => {
    setSaved(false);
    setS({ ...s, [k]: v });
  };
  const grades: Grade[] = s.gradingScale;
  const setGrade = (i: number, patch: Partial<Grade>) =>
    set("gradingScale", grades.map((g, j) => (i === j ? { ...g, ...patch } : g)));

  async function save() {
    setError("");
    const r = await run(() =>
      api("/school/settings", "PUT", {
        name: s.name,
        motto: s.motto || null,
        address: s.address || null,
        phone: s.phone || null,
        email: s.email || null,
        passMark: Number(s.passMark),
        gradingScale: [...grades].sort((a, b) => b.min - a.min),
        studentsMustChoosePassword: !!s.studentsMustChoosePassword,
        teachersCanResetStudentPasswords: !!s.teachersCanResetStudentPasswords,
      })
    );
    if (r) setSaved(true);
  }

  return (
    <div className="grid gap-5 md:grid-cols-2">
      <Card title="School profile">
        <div className="space-y-3">
          <Field label="School name">
            <input className={inputCls} value={s.name ?? ""} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <Field label="Motto">
            <input className={inputCls} value={s.motto ?? ""} onChange={(e) => set("motto", e.target.value)} />
          </Field>
          <Field label="Address">
            <input className={inputCls} value={s.address ?? ""} onChange={(e) => set("address", e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Phone">
              <input className={inputCls} value={s.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
            </Field>
            <Field label="Email">
              <input className={inputCls} value={s.email ?? ""} onChange={(e) => set("email", e.target.value)} />
            </Field>
          </div>
        </div>
      </Card>

      <Card title="Student login rules" className="md:col-span-2">
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={!!s.studentsMustChoosePassword} onChange={e => set("studentsMustChoosePassword", e.target.checked)} /><span>Students must choose their own password at first sign-in <span className="block text-slate-500">Off by default. Staff accounts always require a password change.</span></span></label>
        <label className="mt-4 flex items-start gap-3 text-sm"><input type="checkbox" checked={!!s.teachersCanResetStudentPasswords} onChange={e => set("teachersCanResetStudentPasswords", e.target.checked)} /><span>Allow teachers to give new login details to students in their assigned classes <span className="block text-slate-500">Off by default. Administrators can always manage student logins.</span></span></label>
      </Card>

      <Card title="School Crest / Logo">
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Upload the school crest or logo. PNG, JPEG or WebP only (no SVG, max 512 KB). The image is stored in the database so backups include it, and it is displayed across student exams, score sheets, and the login page.
          </p>
          <div className="flex items-center gap-4">
            {s.hasLogo ? (
              <img
                src={`/api/branding/logo?v=${logoVersion}`}
                alt="School crest"
                className="h-20 w-20 rounded-xl border border-slate-200 bg-white object-contain p-1 shadow-sm"
              />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-xl bg-slate-100 text-slate-400 font-bold border border-slate-200 text-xs text-center p-2">
                No Logo Uploaded
              </div>
            )}
            <div className="space-y-2">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="text-xs"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 512 * 1024) {
                    setError("Logo file size exceeds the 512 KB limit.");
                    return;
                  }
                  setError("");
                  const reader = new FileReader();
                  reader.onload = async () => {
                    try {
                      const dataUrl = reader.result as string;
                      const res = await api<{ version: number }>("/branding/logo", "POST", { data: dataUrl });
                      setLogoVersion(res.version);
                      set("hasLogo", true);
                      setSaved(true);
                    } catch (err: any) {
                      setError(err.message || "Upload failed");
                    }
                  };
                  reader.onerror = () => {
                    setError("Failed to read file.");
                  };
                  reader.readAsDataURL(file);
                  e.target.value = "";
                }}
              />
              {s.hasLogo && (
                <button
                  type="button"
                  className="block text-xs font-semibold text-red-600 hover:underline"
                  onClick={async () => {
                    if (confirm("Remove school logo?")) {
                      await api("/branding/logo", "DELETE");
                      setLogoVersion((v) => v + 1);
                      set("hasLogo", false);
                    }
                  }}
                >
                  Remove logo
                </button>
              )}
            </div>
          </div>
        </div>
      </Card>

      <Card title="Grading rules" className="md:col-span-2">
        <div className="space-y-3">
          <div className="max-w-xs">
            <Field label="Pass mark (%)">
              <input className={inputCls} type="number" min={0} max={100} value={s.passMark} onChange={(e) => set("passMark", e.target.value)} />
            </Field>
          </div>
          <div className="space-y-2">
            <div className="grid grid-cols-[4rem_6rem_1fr] gap-2 text-xs font-semibold text-slate-500">
              <span>Grade</span>
              <span>Min %</span>
              <span>Remark</span>
            </div>
            {grades.map((g, i) => (
              <div key={i} className="grid grid-cols-[4rem_6rem_1fr] gap-2">
                <input className={inputCls} value={g.grade} onChange={(e) => setGrade(i, { grade: e.target.value })} />
                <input className={inputCls} type="number" value={g.min} onChange={(e) => setGrade(i, { min: Number(e.target.value) })} />
                <input className={inputCls} value={g.remark} onChange={(e) => setGrade(i, { remark: e.target.value })} />
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div className="md:col-span-2 space-y-3">
        {error && <Notice kind="error">{error}</Notice>}
        {saved && <Notice kind="ok">Settings saved.</Notice>}
        <button className={btnCls} disabled={busy || !s.name} onClick={save}>
          {busy ? "Saving…" : "Save settings"}
        </button>
      </div>
    </div>
  );
}
