import { useEffect, useState } from "react";
import { api } from "../lib/api";
import SchoolTab from "./admin/SchoolTab";
import AcademicTab from "./admin/AcademicTab";
import ClassesSubjectsTab from "./admin/ClassesSubjectsTab";
import PeoplePage from "./admin/PeoplePage";
import AuditTab from "./admin/AuditTab";
import ExamsTab from "./teaching/ExamsTab";
import BanksTab from "./teaching/BanksTab";
import TermScoreSheetTab from "./teaching/TermScoreSheetTab";
import StaffAccessTab from "./admin/StaffAccessTab";

const TABS = [
  ["school", "School profile", SchoolTab],
  ["academic", "Sessions & terms", AcademicTab],
  ["classes", "Classes & subjects", ClassesSubjectsTab],
  ["users", "People", PeoplePage],
  ["banks", "Question banks", BanksTab],
  ["exams", "Exams", ExamsTab],
  ["scoresheet", "Term score sheets", TermScoreSheetTab],
  ["audit", "Audit log", AuditTab],
  ["staffaccess", "Staff access", StaffAccessTab],
] as const;

export default function AdminApp() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("school");
  const [failedStaffLogins, setFailedStaffLogins] = useState<number | null>(null);
  useEffect(() => {
    api<{ count: number }>("/users/staff-login-failures")
      .then((r) => setFailedStaffLogins(r.count))
      .catch(() => setFailedStaffLogins(null));
  }, []);
  const Current = TABS.find((t) => t[0] === tab)![2];
  return (
    <div>
      {failedStaffLogins !== null && <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">Failed staff sign-ins in the last 24 hours: <strong>{failedStaffLogins}</strong></p>}
      <nav className="mb-5 flex flex-wrap gap-1">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`rounded-md px-3 py-1.5 text-sm ${tab === id ? "bg-emerald-700 text-white" : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"}`}
          >
            {label}
          </button>
        ))}
      </nav>
      <Current />
    </div>
  );
}
