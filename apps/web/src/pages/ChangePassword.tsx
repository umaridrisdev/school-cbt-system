import { useEffect, useState } from "react";
import { api, type User } from "../lib/api";
import { Notice, useAction } from "../lib/ui";

type Branding = { name: string; motto?: string | null; hasLogo: boolean; version: number };

const inputCls =
  "h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/30";

export default function ChangePassword({
  onDone,
  onLogout,
  onCancel,
}: {
  onDone: () => void;
  onLogout: () => void;
  onCancel?: () => void;
}) {
  const [branding, setBranding] = useState<Branding | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    api<Branding>("/branding")
      .then(setBranding)
      .catch(() => {});
  }, []);

  const name = branding?.name || "Computer-Based Test";
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (next !== confirm) return setError("New passwords do not match.");
    if (next.length < 8) return setError("New password must be at least 8 characters.");
    const r = await run(() =>
      api("/auth/change-password", "POST", { currentPassword: current, newPassword: next })
    );
    if (r) onDone();
  }

  const isForced = !onCancel;

  return (
    <main className="flex min-h-dvh bg-gradient-to-br from-slate-800 via-slate-700 to-emerald-900 p-4">
      <div className="m-auto w-full max-w-sm rounded-2xl border border-slate-100/20 bg-white p-6 shadow-2xl sm:p-8">
        {/* School identity */}
        <header className="mb-6 text-center">
          {branding?.hasLogo ? (
            <img
              src={`/api/branding/logo?v=${branding.version}`}
              alt={`${name} logo`}
              width={80}
              height={80}
              className="mx-auto h-20 w-20 object-contain"
            />
          ) : (
            <div
              className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-700 text-2xl font-semibold text-white"
              aria-label={`${name} initials`}
            >
              {initials || "DA"}
            </div>
          )}
          <h1 className="mt-3 break-words text-xl font-semibold leading-snug text-slate-900">
            {name}
          </h1>
          {branding?.motto && (
            <p className="mt-1 text-sm text-slate-500">{branding.motto}</p>
          )}
          <p className="mt-2 text-sm text-slate-600">
            {isForced ? "Choose a new password" : "Change your password"}
          </p>
        </header>

        <form onSubmit={submit} className="space-y-4">
          {isForced && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              You must set a new password before continuing.
            </p>
          )}
          {error && <Notice kind="error">{error}</Notice>}

          <label className="block text-sm font-medium text-slate-700">
            {isForced ? "Temporary password" : "Current password"}
            <input
              className={`${inputCls} mt-1`}
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoFocus
              autoComplete="current-password"
            />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            New password <span className="font-normal text-slate-400">(min 8 characters)</span>
            <input
              className={`${inputCls} mt-1`}
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              autoComplete="new-password"
            />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Confirm new password
            <input
              className={`${inputCls} mt-1`}
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
            />
          </label>

          <button
            type="submit"
            disabled={busy || !current || !next || !confirm}
            className="h-12 w-full rounded-lg bg-emerald-700 text-base font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-50"
          >
            {busy ? "Saving…" : "Save password"}
          </button>

          {onCancel ? (
            <button
              type="button"
              className="w-full text-sm text-slate-500 hover:underline"
              onClick={onCancel}
            >
              Cancel and go back
            </button>
          ) : (
            <button
              type="button"
              className="w-full text-sm text-slate-500 hover:underline"
              onClick={onLogout}
            >
              Sign out
            </button>
          )}
        </form>

        <p className="mt-5 text-center text-xs text-slate-500">
          Need help? Ask your teacher or the exam supervisor.
        </p>
      </div>
    </main>
  );
}
