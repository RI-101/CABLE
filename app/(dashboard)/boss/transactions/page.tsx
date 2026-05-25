import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";
import { AnalyticsCharts } from "./AnalyticsCharts";
import { TransactionsList } from "./TransactionsList";

export const dynamic = "force-dynamic";
export const metadata = { title: "Transactions & Analytics — ARKS" };

export default async function TransactionsPage() {
  await requireRole(["boss"]);
  const supabase = createClient();

  const [networksResp, paymentsResp, jobsResp, complaintsResp, metricsResp] = await Promise.all([
    supabase.from("networks").select("id, name").order("name"),
    supabase
      .from("payments")
      .select("amount, network_id, payment_method, created_at, customer_id"),
    supabase
      .from("automation_jobs")
      .select("job_type, status, network_id, created_at, completed_at, attempts"),
    supabase
      .from("complaints")
      .select("status, priority, resolved_at, created_at, sla_deadline"),
    supabase
      .from("network_metrics")
      .select("network_id, active_subscribers, inactive_subscribers, total_subscribers, expiring_7d, actual_balance, fetched_at")
      .order("fetched_at", { ascending: false })
  ]);

  const networks = networksResp.data ?? [];
  const payments = paymentsResp.data ?? [];
  const jobs = jobsResp.data ?? [];
  const complaints = complaintsResp.data ?? [];
  const metrics = metricsResp.data ?? [];

  // KPIs
  const totalRevenue = payments.reduce((s, p) => s + Number(p.amount), 0);

  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const mtdRevenue = payments
    .filter((p) => new Date(p.created_at) >= monthStart)
    .reduce((s, p) => s + Number(p.amount), 0);

  const completedJobs = jobs.filter((j) => j.status === "completed").length;
  const failedJobs = jobs.filter((j) => j.status === "failed").length;
  const pendingJobs = jobs.filter((j) =>
    ["pending", "processing", "retrying"].includes(j.status)
  ).length;

  const openComplaints = complaints.filter((c) =>
    ["open", "assigned", "in_progress", "escalated"].includes(c.status)
  ).length;

  // Latest metric per network
  const latestByNetwork: Record<string, typeof metrics[0]> = {};
  for (const m of metrics) {
    if (!latestByNetwork[m.network_id]) latestByNetwork[m.network_id] = m;
  }
  const totalActive = Object.values(latestByNetwork).reduce((s, m) => s + (m.active_subscribers ?? 0), 0);
  const totalSubs = Object.values(latestByNetwork).reduce((s, m) => s + (m.total_subscribers ?? 0), 0);
  const totalExpiring = Object.values(latestByNetwork).reduce((s, m) => s + (m.expiring_7d ?? 0), 0);
  const totalWallet = Object.values(latestByNetwork).reduce((s, m) => s + Number(m.actual_balance ?? 0), 0);

  // 6-month revenue series + by-network for the chart
  const seriesMap = new Map<string, Record<string, number | string>>();
  const sixMo = new Date();
  sixMo.setMonth(sixMo.getMonth() - 5);
  sixMo.setDate(1);
  for (let i = 0; i < 6; i++) {
    const d = new Date(sixMo);
    d.setMonth(sixMo.getMonth() + i);
    const key = d.toISOString().slice(0, 7);
    const obj: Record<string, number | string> = { period: key, total: 0 };
    for (const n of networks) obj[n.name] = 0;
    seriesMap.set(key, obj);
  }
  for (const p of payments) {
    const key = new Date(p.created_at).toISOString().slice(0, 7);
    const bucket = seriesMap.get(key);
    if (!bucket) continue;
    const netName = networks.find((n) => n.id === p.network_id)?.name ?? "Other";
    bucket[netName] = Number(bucket[netName] ?? 0) + Number(p.amount);
    bucket.total = Number(bucket.total ?? 0) + Number(p.amount);
  }
  const revenueSeries = Array.from(seriesMap.values());

  // Payment method breakdown
  const byMethod: Record<string, number> = {};
  for (const p of payments) byMethod[p.payment_method] = (byMethod[p.payment_method] || 0) + Number(p.amount);

  // Job-status pie
  const jobStatus: Record<string, number> = {};
  for (const j of jobs) jobStatus[j.status] = (jobStatus[j.status] || 0) + 1;

  // Network distribution (active subs per network) for pie
  const networkDistribution = networks.map((n) => ({
    name: n.name,
    value: latestByNetwork[n.id]?.active_subscribers ?? 0,
    total: latestByNetwork[n.id]?.total_subscribers ?? 0,
    expiring: latestByNetwork[n.id]?.expiring_7d ?? 0
  }));

  return (
    <div className="p-6 lg:p-8 space-y-8 max-w-7xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Transactions &amp; Analytics</h1>
        <p className="text-sm text-text-muted mt-1">
          Revenue trends, automation throughput, customer health.
          All data is live from your ARKS database and Hathway sync.
        </p>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Revenue (all time)" value={formatCurrency(totalRevenue)} sub={`${payments.length} payments`} tone="default" />
        <Kpi label="Revenue MTD" value={formatCurrency(mtdRevenue)} sub="this month" tone="success" />
        <Kpi label="Active subscribers" value={totalActive.toLocaleString("en-IN")} sub={`${totalSubs.toLocaleString("en-IN")} total`} tone="default" />
        <Kpi label="Expiring 7 days" value={totalExpiring.toLocaleString("en-IN")} sub={totalExpiring > 50 ? "needs attention" : "healthy"} tone={totalExpiring > 50 ? "warning" : "default"} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Wallet (3 nets)" value={formatCurrency(totalWallet)} tone="default" />
        <Kpi label="Jobs completed" value={completedJobs.toLocaleString("en-IN")} sub={`${pendingJobs} queued`} tone="success" />
        <Kpi label="Jobs failed" value={failedJobs.toLocaleString("en-IN")} tone={failedJobs > 0 ? "warning" : "default"} />
        <Kpi label="Open complaints" value={openComplaints.toLocaleString("en-IN")} sub={`${complaints.length} all-time`} tone={openComplaints > 10 ? "warning" : "default"} />
      </div>

      <AnalyticsCharts
        revenueSeries={revenueSeries}
        networkNames={networks.map((n) => n.name)}
        byMethod={byMethod}
        jobStatus={jobStatus}
        networkDistribution={networkDistribution}
      />

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Per-network breakdown</h2>
        </CardHeader>
        <CardBody className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wider text-text-muted">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Network</th>
                <th className="text-left px-5 py-3 font-medium">Active</th>
                <th className="text-left px-5 py-3 font-medium">Inactive</th>
                <th className="text-left px-5 py-3 font-medium">Total</th>
                <th className="text-left px-5 py-3 font-medium">Expiring 7d</th>
                <th className="text-left px-5 py-3 font-medium">Wallet</th>
                <th className="text-left px-5 py-3 font-medium">Revenue MTD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {networks.map((n) => {
                const m = latestByNetwork[n.id];
                const netMtd = payments
                  .filter((p) => p.network_id === n.id && new Date(p.created_at) >= monthStart)
                  .reduce((s, p) => s + Number(p.amount), 0);
                return (
                  <tr key={n.id} className="hover:bg-surface-2 transition">
                    <td className="px-5 py-3">{n.name}</td>
                    <td className="px-5 py-3 font-mono">{m?.active_subscribers?.toLocaleString("en-IN") ?? "—"}</td>
                    <td className="px-5 py-3 font-mono text-text-muted">{m?.inactive_subscribers?.toLocaleString("en-IN") ?? "—"}</td>
                    <td className="px-5 py-3 font-mono">{m?.total_subscribers?.toLocaleString("en-IN") ?? "—"}</td>
                    <td className="px-5 py-3 font-mono">
                      {m?.expiring_7d != null ? (
                        <Badge tone={m.expiring_7d > 50 ? "warning" : "default"}>
                          {m.expiring_7d.toLocaleString("en-IN")}
                        </Badge>
                      ) : "—"}
                    </td>
                    <td className="px-5 py-3 font-mono">{formatCurrency(m?.actual_balance ?? null)}</td>
                    <td className="px-5 py-3 font-mono">{formatCurrency(netMtd)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardBody>
      </Card>

      <TransactionsList />
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  tone
}: {
  label: string;
  value: string;
  sub?: string;
  tone: "success" | "warning" | "default";
}) {
  const accent =
    tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-text";
  return (
    <div className="bg-surface border border-border rounded-lg p-5">
      <div className="text-[10px] uppercase tracking-[0.12em] text-text-muted font-medium">{label}</div>
      <div className={`stat-hero-sm mt-2 ${accent}`}>{value}</div>
      {sub ? <div className="mt-1.5 text-xs text-text-muted">{sub}</div> : null}
    </div>
  );
}
