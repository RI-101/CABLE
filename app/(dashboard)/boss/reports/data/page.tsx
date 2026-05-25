import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ReportDataClient } from "./ReportDataClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Report data — ARKS" };

const REPORT_LABELS: Record<string, string> = {
  plan_expiry: "Plan Expiry",
  top_up_required: "Top Up Required",
  service_status: "Active/Inactive Status",
  expired_report: "Expired Report",
  consolidated_statement: "Consolidated LCO Statement",
  transaction_summary: "Transaction Summary",
  customer_master_excel: "Customer Master (XLSX)"
};

export default async function ReportDataPage() {
  await requireRole(["boss"]);
  const supabase = createClient();

  const [{ data: networks }, { data: runs }] = await Promise.all([
    supabase.from("networks").select("id, name").order("name"),
    supabase
      .from("report_runs")
      .select(
        "id, network_id, report_type, status, row_count, triggered_at, completed_at, duration_ms, error_message"
      )
      .order("triggered_at", { ascending: false })
      .limit(200)
  ]);

  type RunRow = {
    id: string;
    network_id: string;
    report_type: string;
    status: string;
    row_count: number | null;
    triggered_at: string;
    completed_at: string | null;
    duration_ms: number | null;
    error_message: string | null;
  };

  const runRows: RunRow[] = (runs ?? []) as RunRow[];
  const latestByKey = new Map<string, RunRow>();
  for (const r of runRows) {
    const key = `${r.network_id}__${r.report_type}`;
    if (!latestByKey.has(key)) latestByKey.set(key, r);
  }

  const reportTypes = Array.from(new Set(runRows.map((r) => r.report_type)));

  const matrix: Array<{
    network_id: string;
    network_name: string;
    cells: Record<string, RunRow | undefined>;
  }> = (networks ?? []).map((n) => ({
    network_id: n.id,
    network_name: n.name,
    cells: Object.fromEntries(
      reportTypes.map((t) => [t, latestByKey.get(`${n.id}__${t}`)])
    )
  }));

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-7xl">
      <header className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Report data</h1>
          <p className="text-sm text-text-muted mt-1">
            Scraped reports per network. Daily auto-sync at 02:30 UTC (08:00 IST)
            via pg_cron and Vercel Cron.
          </p>
        </div>
        <Link
          href="/boss/reports/hathway"
          className="text-xs text-accent hover:underline"
        >
          → Browse all 44 reports
        </Link>
      </header>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Latest run per network × report</h2>
        </CardHeader>
        <CardBody className="p-0 overflow-x-auto">
          {reportTypes.length === 0 ? (
            <div className="px-5 py-10 text-center text-text-muted text-sm">
              No report runs yet. Once the Python worker is running and a daily sync
              fires, results show up here. To trigger a wave manually, run the SQL:
              <pre className="mt-3 inline-block bg-bg border border-border rounded px-3 py-2 font-mono text-xs">SELECT public.queue_daily_syncs();</pre>
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wider text-text-muted bg-surface-2">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Network</th>
                  {reportTypes.map((t) => (
                    <th key={t} className="text-left px-5 py-3 font-medium">
                      {REPORT_LABELS[t] ?? t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {matrix.map((row) => (
                  <tr key={row.network_id} className="hover:bg-surface-2 transition">
                    <td className="px-5 py-3">{row.network_name}</td>
                    {reportTypes.map((t) => {
                      const cell = row.cells[t];
                      if (!cell) {
                        return (
                          <td key={t} className="px-5 py-3 text-text-muted text-xs">
                            —
                          </td>
                        );
                      }
                      const tone =
                        cell.status === "completed"
                          ? "success"
                          : cell.status === "failed"
                            ? "danger"
                            : cell.status === "empty"
                              ? "warning"
                              : "default";
                      return (
                        <td key={t} className="px-5 py-3">
                          <div className="flex flex-col gap-0.5">
                            <Badge tone={tone}>{cell.status}</Badge>
                            <div className="text-xs font-mono">
                              {cell.row_count ?? 0} rows
                            </div>
                            <div className="text-xs text-text-muted">
                              {new Date(cell.triggered_at).toLocaleString("en-IN", {
                                day: "numeric",
                                month: "short",
                                hour: "2-digit",
                                minute: "2-digit"
                              })}
                            </div>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>

      <ReportDataClient networks={networks ?? []} />
    </div>
  );
}
