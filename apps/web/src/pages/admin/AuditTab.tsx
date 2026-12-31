import { useEffect, useState, useCallback } from "react";
import { api } from "../../lib/api";
import { Card, inputCls, btnCls, btnGhost } from "../../lib/ui";

type AuditEntry = {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  details: any;
  createdAt: string;
  actor: { id: string; username: string; fullName: string } | null;
};

type ActorOption = {
  id: string;
  username: string;
  fullName: string;
};

type AuditResponse = {
  logs: AuditEntry[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  availableActions: string[];
  availableActors: ActorOption[];
};

export default function AuditTab() {
  const [data, setData] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedAction, setSelectedAction] = useState<string>("");
  const [selectedActor, setSelectedActor] = useState<string>("");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (selectedAction) params.append("action", selectedAction);
    if (selectedActor) params.append("actorId", selectedActor);
    if (startDate) params.append("startDate", startDate);
    if (endDate) params.append("endDate", endDate);
    params.append("page", String(page));
    params.append("limit", String(limit));

    try {
      const res = await api<AuditResponse>("/audit?" + params.toString());
      setData(res);
    } catch (e) {
      console.error("Failed to fetch audit logs:", e);
    } finally {
      setLoading(false);
    }
  }, [selectedAction, selectedActor, startDate, endDate, page, limit]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    fetchLogs();
  }

  function handleReset() {
    setSelectedAction("");
    setSelectedActor("");
    setStartDate("");
    setEndDate("");
    setPage(1);
  }

  const logs = data?.logs ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;

  return (
    <div className="space-y-4">
      <Card title="Audit Trail and Activity Log">
        <form onSubmit={handleFilterSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Filter Action</label>
              <select
                className={inputCls}
                value={selectedAction}
                onChange={(e) => { setSelectedAction(e.target.value); setPage(1); }}
              >
                <option value="">All actions</option>
                {data?.availableActions?.map((act) => (
                  <option key={act} value={act}>{act}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Filter User</label>
              <select
                className={inputCls}
                value={selectedActor}
                onChange={(e) => { setSelectedActor(e.target.value); setPage(1); }}
              >
                <option value="">All users</option>
                {data?.availableActors?.map((usr) => (
                  <option key={usr.id} value={usr.id}>{usr.fullName} ({usr.username})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">From Date</label>
              <input
                type="date"
                className={inputCls}
                value={startDate}
                onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">To Date</label>
              <input
                type="date"
                className={inputCls}
                value={endDate}
                onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
              />
            </div>
          </div>
          <div className="flex items-center justify-between pt-1 text-sm">
            <div className="flex items-center gap-2">
              <button type="submit" className={btnCls}>Apply Filters</button>
              {(selectedAction || selectedActor || startDate || endDate) && (
                <button type="button" onClick={handleReset} className={btnGhost}>Clear Filters</button>
              )}
            </div>
            <div className="text-slate-500 text-xs">
              Total records: <strong className="text-slate-800">{total}</strong>
            </div>
          </div>
        </form>
      </Card>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-100 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2.5">Timestamp</th>
              <th className="px-3 py-2.5">Actor</th>
              <th className="px-3 py-2.5">Action</th>
              <th className="px-3 py-2.5">Target</th>
              <th className="px-3 py-2.5">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={5} className="p-4 text-center text-slate-500">Loading audit records...</td></tr>
            ) : logs.length === 0 ? (
              <tr><td colSpan={5} className="p-4 text-center text-slate-500">No audit logs found matching criteria.</td></tr>
            ) : (
              logs.map((r) => {
                const isExpanded = expandedId === r.id;
                return (
                  <tr key={r.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-3 py-2 whitespace-nowrap text-xs text-slate-500">
                      {new Date(r.createdAt).toLocaleString([], { dateStyle: "short", timeStyle: "medium" })}
                    </td>
                    <td className="px-3 py-2">
                      {r.actor ? (
                        <div>
                          <div className="font-medium text-slate-800 text-xs">{r.actor.fullName}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{r.actor.username}</div>
                        </div>
                      ) : (
                        <span className="text-slate-400 text-xs italic">system</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-block rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                        {r.action}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      <span className="font-medium">{r.entity}</span>
                      {r.entityId && <span className="text-[10px] text-slate-400 block font-mono truncate max-w-[120px]">{r.entityId}</span>}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {r.details ? (
                        <div>
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : r.id)}
                            className="text-emerald-700 hover:underline text-xs flex items-center gap-1 font-mono"
                          >
                            {isExpanded ? "Hide details ▲" : "View details ▼"}
                          </button>
                          {isExpanded && (
                            <pre className="mt-1.5 p-2 bg-slate-900 text-emerald-300 rounded text-[11px] overflow-x-auto max-w-md font-mono">
                              {JSON.stringify(r.details, null, 2)}
                            </pre>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400 text-xs">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        {/* Pagination footer */}
        <div className="flex flex-wrap items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
              value={limit}
              onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
            <span>
              Showing {logs.length === 0 ? 0 : (page - 1) * limit + 1}–{Math.min(page * limit, total)} of {total}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              className={btnGhost + " text-xs py-1 px-2.5"}
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              ← Previous
            </button>
            <span className="font-medium text-slate-800">
              Page {page} of {totalPages}
            </span>
            <button
              className={btnGhost + " text-xs py-1 px-2.5"}
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
