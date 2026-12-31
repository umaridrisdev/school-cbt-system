import { useEffect, useState } from "react";
import { api, type User } from "./lib/api";
import Login from "./pages/Login";
import ChangePassword from "./pages/ChangePassword";
import AdminApp from "./pages/AdminApp";
import TeacherApp from "./pages/TeacherApp";
import StudentApp from "./pages/student/StudentApp";

type Branding = {
  name: string;
  motto?: string | null;
  hasLogo: boolean;
  version: number;
};

export default function App() {
  const portal = window.location.pathname === "/staff" || window.location.pathname.startsWith("/staff/") ? "staff" : "student";
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [changingPassword, setChangingPassword] = useState(false);
  const [branding, setBranding] = useState<Branding>({
    name: "Your School",
    motto: null,
    hasLogo: false,
    version: 0,
  });

  useEffect(() => {
    api<{ user: User }>("/auth/me")
      .then((r) => {
        const isStaff = r.user.role === "ADMIN" || r.user.role === "TEACHER";
        if ((portal === "staff") === isStaff) setUser(r.user);
        else api("/auth/logout", "POST").catch(() => {});
      })
      .catch(() => setUser(null))
      .finally(() => setLoading(false));

    api<Branding>("/branding")
      .then((b) => setBranding(b))
      .catch(() => {});
  }, []);

  async function logout() {
    await api("/auth/logout", "POST").catch(() => {});
    setUser(null);
  }

  if (loading) return <p className="p-8 text-slate-500">Loading…</p>;
  if (!user) return <Login onLogin={setUser} portal={portal} />;
  if (user.mustChangePassword || changingPassword)
    return (
      <ChangePassword
        onDone={() => {
          setUser({ ...user, mustChangePassword: false });
          setChangingPassword(false);
        }}
        onLogout={logout}
        onCancel={user.mustChangePassword ? undefined : () => setChangingPassword(false)}
      />
    );

  const initials = branding.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          {branding.hasLogo ? (
            <img
              src={`/api/branding/logo?v=${branding.version}`}
              alt={`${branding.name} crest`}
              className="h-11 w-11 rounded-xl border border-slate-200 bg-white p-0.5 object-contain shadow-sm"
            />
          ) : (
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-800 text-sm font-black text-white shadow-sm">
              {initials || "DA"}
            </div>
          )}
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
              {branding.name} <span className="text-emerald-700 font-extrabold">CBT</span>
            </h1>
            <p className="text-xs text-slate-500">
              {user.fullName} · <span className="capitalize font-semibold text-slate-700">{user.role.toLowerCase()}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setChangingPassword(true)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px]"
          >
            Change password
          </button>
          <button
            onClick={logout}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px]"
          >
            Sign out
          </button>
        </div>
      </header>
      {user.role === "ADMIN" ? (
        <AdminApp />
      ) : user.role === "TEACHER" ? (
        <TeacherApp />
      ) : (
        <StudentApp />
      )}
    </div>
  );
}
