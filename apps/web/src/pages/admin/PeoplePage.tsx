import { useState } from "react";
import UsersTab from "./UsersTab";
import PeopleTab from "./PeopleTab";
export default function PeoplePage() {
  const [tab, setTab] = useState<"accounts" | "find">("accounts");
  return <><nav className="mb-4 flex gap-2"><button className={`rounded px-3 py-2 text-sm ${tab === "accounts" ? "bg-emerald-700 text-white" : "border"}`} onClick={() => setTab("accounts")}>Accounts and import</button><button className={`rounded px-3 py-2 text-sm ${tab === "find" ? "bg-emerald-700 text-white" : "border"}`} onClick={() => setTab("find")}>Find a student</button></nav>{tab === "accounts" ? <UsersTab /> : <PeopleTab admin />}</>;
}
