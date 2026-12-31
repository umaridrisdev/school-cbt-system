import { useEffect, useState } from "react";
import { api } from "../lib/api";

export type LoginSlip = { fullName: string; username: string; temporaryPassword: string; className?: string };
export default function LoginSlips({ slips, className, onClose }: { slips: LoginSlip[]; className: string; onClose: () => void }) {
  const [branding, setBranding] = useState<{ name: string; hasLogo: boolean; version: number }>({ name: "School", hasLogo: false, version: 0 });
  useEffect(() => { api<any>("/branding").then(setBranding).catch(() => {}); }, []);
  return <div className="login-slip-overlay fixed inset-0 z-50 overflow-auto bg-white p-4">
    <div className="print:hidden mb-4 flex flex-wrap gap-2"><button className="rounded bg-emerald-700 px-4 py-2 text-white" onClick={() => window.print()}>Print login slips</button><button className="rounded border px-4 py-2" onClick={onClose}>Close</button></div>
    <p className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 font-semibold">These passwords are shown only now. Hand each slip to its student privately.</p>
    <main className="slip-print grid grid-cols-2 gap-3">
      {slips.map((s, i) => <article key={`${s.username}-${i}`} className="break-inside-avoid rounded border-2 border-slate-700 p-4">
        <header className="mb-3 flex items-center gap-3 border-b pb-2">{branding.hasLogo && <img className="h-12 w-12 object-contain" src={`/api/branding/logo?v=${branding.version}`} />}<h2 className="text-lg font-bold">{branding.name}</h2></header>
        <p><b>Student:</b> {s.fullName}</p><p><b>Class:</b> {s.className || className}</p><p><b>Username:</b> <span className="font-mono">{s.username}</span></p><p className="mt-2 text-xl"><b>Password:</b> <span className="font-mono font-bold">{s.temporaryPassword}</span></p>
        <p className="mt-2"><b>Website:</b> {window.location.origin}</p><ol className="mt-2 list-inside list-decimal text-sm"><li>Open the website above and choose Student sign in.</li><li>Enter your username and password exactly as shown.</li><li>Keep these details private and sign in before your assessment.</li></ol>
      </article>)}
    </main>
    {slips.length > 0 && <section className="supervisor-list mt-8 break-before-page"><h2 className="mb-3 text-xl font-bold">{className} — Supervisor class list</h2><div className="grid grid-cols-1 gap-x-4 text-xs sm:grid-cols-3">{slips.map((s, i) => <div key={s.username} className="flex break-inside-avoid justify-between border-b py-1"><span>{i + 1}. {s.fullName}</span><span className="font-mono">{s.username}</span></div>)}</div></section>}
    <style>{`@media print { @page { size: A4; margin: 10mm; } body * { visibility: hidden; } .login-slip-overlay, .login-slip-overlay * { visibility: visible; } .login-slip-overlay { position: absolute !important; inset: 0 !important; overflow: visible !important; } body { print-color-adjust: exact; } .slip-print { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8mm; } article { min-height: 115mm; } .supervisor-list { break-before: page; } .supervisor-list > div { grid-template-columns: repeat(3,minmax(0,1fr)); }`}</style>
  </div>;
}
