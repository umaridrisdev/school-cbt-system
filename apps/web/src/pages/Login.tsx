import { useEffect, useState } from "react";
import { api, ApiError, type User } from "../lib/api";

type Branding = { name: string; motto?: string | null; hasLogo: boolean; version: number };

const inputCls =
  "h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/30";

export default function Login({ onLogin, portal = "student" }: { onLogin: (u: User) => void; portal?: "student" | "staff" }) {
  const [branding, setBranding] = useState<Branding | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
    if (!username.trim() || !password) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ user: User }>("/auth/login", "POST", {
        username: username.trim(),
        password,
        portal,
      });
      onLogin(r.user);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401)
        setError("Wrong username or password. Check and try again.");
      else if (err instanceof ApiError && err.status === 429)
        setError("Too many tries. Please wait a few minutes or ask your teacher.");
      else
        setError("Cannot reach the exam server. Check your Wi-Fi and try again.");
    } finally {
      setBusy(false);
    }
  }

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
          <p className="mt-2 text-sm text-slate-600">{portal === "staff" ? "Staff sign in" : "Computer-Based Test — Sign in"}</p>
        </header>

        {/* Login form */}
        <form onSubmit={submit} className="space-y-4">
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {error}
            </p>
          )}

          <label className="block text-sm font-medium text-slate-700">
            Username
            <input
              id="login-username"
              className={`${inputCls} mt-1`}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoFocus
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Password
            <div className="relative mt-1">
              <input
                id="login-password"
                className={`${inputCls} pr-20`}
                type={show ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))}
              />
              <button
                type="button"
                onClick={() => setShow(!show)}
                className="absolute right-1 top-1/2 h-10 -translate-y-1/2 rounded-md px-3 text-sm font-medium text-emerald-800 hover:bg-emerald-50"
                tabIndex={-1}
              >
                {show ? "Hide" : "Show"}
              </button>
            </div>
            {caps && (
              <span className="mt-1 block text-xs text-amber-700">
                ⚠ Caps Lock is on.
              </span>
            )}
          </label>

          <button
            type="submit"
            disabled={busy || !username.trim() || !password}
            className="h-12 w-full rounded-lg bg-emerald-700 text-base font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-50"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-500">
          Need help? Ask your teacher or the exam supervisor.
        </p>
        <p className="mt-3 text-center text-sm text-slate-600">
          {portal === "student" ? <a className="font-medium text-emerald-800 underline" href="/staff">Teacher or administrator? Sign in here</a> : <a className="font-medium text-emerald-800 underline" href="/">Student? Sign in here</a>}
        </p>
      </div>
    </main>
  );
}
