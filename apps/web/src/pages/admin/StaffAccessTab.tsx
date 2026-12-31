import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { Card, Notice } from "../../lib/ui";

type Data = { allowedCidrs: string; since: string; blockedSignIns: { ipAddress: string | null; createdAt: string }[] };

export default function StaffAccessTab() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<Data>("/users/staff-access-status").then(setData).catch((e: Error) => setError(e.message)); }, []);
  return <div className="space-y-4">
    {error && <Notice kind="error">{error}</Notice>}
    <Card title="Staff sign-in network access">
      {data && <>
        <p className="text-sm text-slate-700"><strong>Allowed IPv4 addresses and CIDRs:</strong> {data.allowedCidrs}</p>
        <p className="mt-2 text-xs text-slate-500">Teacher cannot sign in? Ask the administrator to check this allowlist and add the teacher PC's fixed IPv4 address or network CIDR to STAFF_ALLOWED_CIDRS in apps/api/.env, then restart the API. Staff sign-in from an unlisted device is refused before password verification.</p>
      </>}
    </Card>
    <Card title="Blocked staff sign-ins (last 24 hours)">
      {!data ? <p className="text-sm text-slate-500">Loading…</p> : data.blockedSignIns.length === 0 ? <p className="text-sm text-slate-500">No blocked sign-ins recorded.</p> :
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-500"><th className="py-2">IP address</th><th>Time</th></tr></thead><tbody>{data.blockedSignIns.map((entry, i) => <tr key={`${entry.createdAt}-${i}`} className="border-t"><td className="py-2 font-mono">{entry.ipAddress || "unknown"}</td><td>{new Date(entry.createdAt).toLocaleString()}</td></tr>)}</tbody></table></div>}
    </Card>
  </div>;
}
