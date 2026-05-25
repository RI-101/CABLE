"use client";

import { useEffect, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type Run = {
  id: string;
  network_id: string;
  network_name: string | null;
  report_type: string;
  status: string;
  row_count: number | null;
  headers: string[] | null;
  rows: string[][] | null;
  error_message: string | null;
  triggered_at: string;
  completed_at: string | null;
  duration_ms: number | null;
};

const REPORT_OPTIONS = [
  { value: "", label: "All reports" },
  { value: "plan_expiry", label: "Plan Expiry" },
  { value: "top_up_required", label: "Top Up Required" },
  { value: "service_status", label: "Active/Inactive Status" },
  { value: "expired_report", label: "Expired Report" },
  { value: "consolidated_statement", label: "Consolidated LCO Statement" },
  { value: "transaction_summary", label: "Transaction Summary" },
  { value: "customer_master_excel", label: "Customer Master (XLSX)" }
];

export function ReportDataClient({
  networks
}: {
  networks: Array<{ id: string; name: string }>;
}) {
  const [reportFilter, setReportFilter] = useState("");
  const [networkFilter, setNetworkFilter] = useState("");
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    const url = new URL("/api/report-runs", window.location.origin);
    if (reportFilter) url.searchParams.set("report_type", reportFilter);
    if (networkFilter) url.searchParams.set("network_id", networkFilter);
    url.searchParams.set("limit", "30");
    try {
      const res = await fetch(url.toString());
      const data = await res.json();
      setRuns(data.runs ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportFilter, networkFilter]);

  async function triggerSyncNow() {
    setTriggering(true);
    setMsg(null);
    try {
      const res = await fetch("/api/cron/sync-all", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMsg({
        kind: "ok",
        text: `Queued ${data.jobs_queued} jobs across ${data.networks_processed} networks`
      });
      setTimeout(load, 3000);
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setTriggering(false);
    }
  }

  const selected = runs.find((r) => r.id === selectedRunId);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-sm font-medium">Recent report runs</h2>
            <p className="text-xs text-text-muted mt-1">
              Click any row to see its scraped data
            </p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Select value={networkFilter} onChange={(e) => setNetworkFilter(e.target.value)} className="min-w-[180px]">
              <option value="">All networks</option>
              {networks.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </Select>
            <Select value={reportFilter} onChange={(e) => setReportFilter(e.target.value)} className="min-w-[180px]">
              {REPORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
            <Button size="sm" onClick={triggerSyncNow} disabled={triggering}>
              {triggering ? "Queuing…" : "Sync Now"}
            </Button>
          </div>
        </div>
        {msg ? (
          <div
            className={`mt-3 text-xs px-3 py-2 rounded-md border ${
              msg.kind === "ok"
                ? "text-success border-success/30 bg-success/10"
                : "text-danger border-danger/30 bg-danger/10"
            }`}
          >
            {msg.text}
          </div>
        ) : null}
      </CardHeader>
      <CardBody className="p-0">
        {loading ? (
          <div className="px-5 py-8 text-center text-text-muted text-sm">Loading…</div>
        ) : runs.length === 0 ? (
          <div className="px-5 py-10 text-center text-text-muted text-sm">
            No runs match the current filters. Click <strong>Sync Now</strong> to queue a fresh wave.
            Requires the Python worker to be running (<code className="font-mono text-xs">cd automation &amp;&amp; .venv/bin/python main.py</code>).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wider text-text-muted bg-surface-2">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">When</th>
                  <th className="text-left px-5 py-3 font-medium">Network</th>
                  <th className="text-left px-5 py-3 font-medium">Report</th>
                  <th className="text-left px-5 py-3 font-medium">Status</th>
                  <th className="text-left px-5 py-3 font-medium">Rows</th>
                  <th className="text-left px-5 py-3 font-medium">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {runs.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedRunId(r.id)}
                    className={`cursor-pointer hover:bg-surface-2 transition ${
                      selectedRunId === r.id ? "bg-surface-2" : ""
                    }`}
                  >
                    <td className="px-5 py-2.5 text-xs text-text-muted whitespace-nowrap">
                      {new Date(r.triggered_at).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit"
                      })}
                    </td>
                    <td className="px-5 py-2.5 text-xs">{r.network_name ?? "—"}</td>
                    <td className="px-5 py-2.5 text-xs">
                      {REPORT_OPTIONS.find((o) => o.value === r.report_type)?.label ?? r.report_type}
                    </td>
                    <td className="px-5 py-2.5">
                      <Badge
                        tone={
                          r.status === "completed"
                            ? "success"
                            : r.status === "failed"
                              ? "danger"
                              : r.status === "empty"
                                ? "warning"
                                : "default"
                        }
                      >
                        {r.status}
                      </Badge>
                    </td>
                    <td className="px-5 py-2.5 font-mono text-xs">
                      {(r.row_count ?? 0).toLocaleString("en-IN")}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-text-muted">
                      {r.duration_ms != null ? `${Math.round(r.duration_ms / 1000)}s` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>

      {selected && selected.rows ? (
        <CardBody className="border-t border-border bg-bg">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-medium">
              {selected.network_name} ·{" "}
              {REPORT_OPTIONS.find((o) => o.value === selected.report_type)?.label ??
                selected.report_type}{" "}
              · {selected.row_count} rows
            </h3>
            {selected.error_message ? (
              <span className="text-xs text-danger">{selected.error_message}</span>
            ) : null}
          </div>
          {selected.headers && selected.headers.length > 0 ? (
            <div className="overflow-auto max-h-[480px] border border-border rounded-md">
              <table className="w-full text-xs">
                <thead className="bg-surface-2 sticky top-0">
                  <tr>
                    {selected.headers.map((h, i) => (
                      <th key={i} className="text-left px-3 py-2 font-medium text-text-muted whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(selected.rows ?? []).slice(0, 200).map((row, ri) => (
                    <tr key={ri} className="hover:bg-surface-2">
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-3 py-1.5 font-mono whitespace-nowrap">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {(selected.rows?.length ?? 0) > 200 ? (
                <div className="px-3 py-2 text-xs text-text-muted bg-surface-2 border-t border-border">
                  Showing first 200 of {selected.row_count} rows
                </div>
              ) : null}
            </div>
          ) : (
            <div className="text-xs text-text-muted">No data captured (report may be empty).</div>
          )}
        </CardBody>
      ) : null}
    </Card>
  );
}
