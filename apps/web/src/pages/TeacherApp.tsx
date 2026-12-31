import { useState } from "react";
import BanksTab from "./teaching/BanksTab";
import ExamsTab from "./teaching/ExamsTab";
import TermScoreSheetTab from "./teaching/TermScoreSheetTab";
import PeopleTab from "./admin/PeopleTab";

export default function TeacherApp() {
  const [tab, setTab] = useState<"exams" | "banks" | "scoresheet" | "people">("exams");
  return (
    <div>
      <nav className="mb-5 flex gap-1">
        {([["exams", "Exams"], ["banks", "Question banks"], ["scoresheet", "Term score sheets"], ["people", "People"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`rounded-md px-3 py-1.5 text-sm ${tab === id ? "bg-emerald-700 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"}`}>{label}</button>
        ))}
      </nav>
      {tab === "exams" ? <ExamsTab /> : tab === "banks" ? <BanksTab /> : tab === "people" ? <PeopleTab /> : <TermScoreSheetTab />}
    </div>
  );
}
