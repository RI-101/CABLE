import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/utils";
import { SyncStatusBanner } from "@/components/SyncStatusBanner";
import { maybeQueueRefresh } from "@/lib/auto-refresh";

export const dynamic = "force-dynamic";
export const metadata = { title: "Boss · Overview — ARKS" };

type LatestMetric = {
  network_id: string;
  fetched_at: string;
  actual_balance: string | number | null;
  active_subscribers: number | null;
  inactive_subscribers: number | null;
  total_subscribers: number | null;
  expiring_7d: number | null;
  last_refreshed_hathway: string | null;
};

export default async function BossOverviewPage() {
  const user = await requireRole(["boss"]);
  const supabase = createClient();

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();
  const fiveDaysAgo = new Date(Date.now() - 5 * 86400000).toISOString().split("T")[0];
  const sixHoursAgo = new Date(Date.now() - 6 * 3600000).toISOString();

  const [
    { data: networks },
    { data: allMetrics },
    { count: arksCustomers },
    { count: openComplaints },
    { count: pendingJobs },
    { count: failedJobsToday },
    { count: churnRisk },
    { data: todayPayments },
    { data: todayTickets },
    { data: clusterComplaints },
  ] = await Promise.all([
    supabase.from("networks").select("id, name, hathway_account_id, is_active").order("name"),
    supabase.from("network_metrics").select("network_id, fetched_at, actual_balance, active_subscribers, inactive_subscribers, total_subscribers, expiring_7d, last_refreshed_hathway").order("fetched_at", { ascending: false }),
    supabase.from("customers").select("*", { count: "exact", head: true }).not("notes", "ilike", "%SYSTEM%"),
    supabase.from("complaints").select("*", { count: "exact", head: true }).in("status", ["open", "assigned", "in_progress", "escalated"]),
    supabase.from("automation_jobs").select("*", { count: "exact", head: true }).in("status", ["pending", "processing", "retrying"]),
    supabase.from("automation_jobs").select("*", { count: "exact", head: true }).eq("status", "failed").gte("created_at", todayIso),
    supabase.from("customers").select("*", { count: "exact", head: true }).not("status", "eq", "cancelled").lte("plan_expiry", fiveDaysAgo),
    supabase.from("payments").select("amount, payment_method, recorded_by").gte("created_at", todayIso),
    supabase.from("tickets").select("id, ticket_type, status, raised_by, resolved_at").gte("created_at", todayIso),
    supabase.from("tickets").select("id, customers(area)").eq("ticket_type", "complaint").gte("created_at", sixHoursAgo).in("status", ["open", "assigned", "in_progress"]),
  ]);

  void maybeQueueRefresh({ source: "boss_dashboard_stale" });

  // Latest metric per network
  const latestByNetwork = new Map<string, LatestMetric>();
  for (const m of allMetrics ?? []) {
    if (!latestByNetwork.has(m.network_id)) latestByNetwork.set(m.network_id, m as LatestMetric);
  }

  // Aggregate totals
  let totalActive = 0, totalInactive = 0, totalAll = 0, totalExpiring = 0, totalWallet = 0;
  for (const m of latestByNetwork.values()) {
    totalActive   += m.active_subscribers   ?? 0;
    totalInactive += m.inactive_subscribers ?? 0;
    totalAll      += m.total_subscribers    ?? 0;
    totalExpiring += m.expiring_7d          ?? 0;
    totalWallet   += Number(m.actual_balance ?? 0);
  }

  // Wallet alerts
  const walletCritical = [...latestByNetwork.entries()]
    .filter(([, m]) => Number(m.actual_balance ?? 0) < 200)
    .map(([id]) => `${networks?.find((n) => n.id === id)?.name ?? id}: ${formatCurrency(latestByNetwork.get(id)!.actual_balance)}`);
  const walletLow = [...latestByNetwork.entries()]
    .filter(([, m]) => { const b = Number(m.actual_balance ?? 0); return b >= 200 && b < 500; })
    .map(([id]) => `${networks?.find((n) => n.id === id)?.name ?? id}: ${formatCurrency(latestByNetwork.get(id)!.actual_balance)}`);

  // Today's collections
  const totalToday = (todayPayments ?? []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const cashToday = (todayPayments ?? []).filter((p) => p.payment_method === "cash").reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const upiToday = (todayPayments ?? []).filter((p) => p.payment_method === "upi").reduce((s, p) => s + (Number(p.amount) || 0), 0);

  // Cash by employee — fetch names for unique recorder IDs
  const recorderIds = [...new Set((todayPayments ?? []).filter((p) => p.payment_method === "cash").map((p) => p.recorded_by).filter(Boolean))];
  const { data: recorders } = recorderIds.length > 0
    ? await supabase.from("users").select("id, full_name").in("id", recorderIds)
    : { data: [] as { id: string; full_name: string }[] };
  const cashByEmployee: Record<string, { name: string; total: number; count: number }> = {};
  for (const p of todayPayments ?? []) {
    if (p.payment_method !== "cash" || !p.recorded_by) continue;
    const name = recorders?.find((u) => u.id === p.recorded_by)?.full_name ?? "Unknown";
    if (!cashByEmployee[p.recorded_by]) cashByEmployee[p.recorded_by] = { name, total: 0, count: 0 };
    cashByEmployee[p.recorded_by].total += Number(p.amount) || 0;
    cashByEmployee[p.recorded_by].count += 1;
  }

  // Today's operations
  const activationsToday = (todayTickets ?? []).filter((t) => t.ticket_type === "activation").length;
  const resolvedToday = (todayTickets ?? []).filter((t) => t.status === "resolved" && t.resolved_at && t.resolved_at >= todayIso).length;

  // Complaint clusters (3+ from same area in last 6h)
  const areaCount: Record<string, number> = {};
  for (const c of clusterComplaints ?? []) {
    const area = (c as { customers?: { area?: string } }).customers?.area;
    if (area) areaCount[area] = (areaCount[area] || 0) + 1;
  }
  const clusters = Object.entries(areaCount).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]);

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-7xl">
      <header className="flex items-end justify-between gap-4">
        <div>
          <div className="text-[10px] uppercase tracking-[0.15em] text-text-muted font-medium mb-1">
            {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
          </div>
          <h1 className="text-3xl font-bold tracking-tight" style={{ letterSpacing: "-0.03em" }}>
            Overview
          </h1>
          <p className="text-text-muted text-sm mt-1">
            Local data — synced daily from Hathway portals.
          </p>
        </div>
        <div className="text-sm text-text-muted shrink-0 hidden sm:block">
          {user.full_name.split(" ")[0]}
        </div>
      </header>

      {/* Critical alerts — shown only when triggered */}
      {walletCritical.length > 0 && (
        <div className="bg-danger/10 border border-danger/40 text-danger rounded-md px-4 py-3 text-sm font-medium">
          Wallet CRITICAL (below ₹200) — {walletCritical.join(" · ")} — activations will fail. Top up immediately.
        </div>
      )}
      {walletLow.length > 0 && (
        <div className="bg-warning/10 border border-warning/40 text-warning rounded-md px-4 py-3 text-sm">
          Wallet low (below ₹500) — {walletLow.join(" · ")} — top up soon.
        </div>
      )}
      {clusters.length > 0 && (
        <div className="bg-warning/10 border border-warning/40 text-warning rounded-md px-4 py-3 text-sm">
          Complaint cluster — {clusters.map(([area, n]) => `${area}: ${n} complaints in 6h`).join(" · ")} — likely cable infrastructure issue. Send one field visit.
        </div>
      )}
      {(failedJobsToday ?? 0) > 0 && (
        <div className="bg-danger/10 border border-danger/40 text-danger rounded-md px-4 py-3 text-sm">
          {failedJobsToday} automation job{(failedJobsToday ?? 0) > 1 ? "s" : ""} failed today — affected customers may not be activated. Check the job queue.
        </div>
      )}

      <SyncStatusBanner />

      {/* Row 1 — subscriber health */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Active subscribers" value={totalActive.toLocaleString("en-IN")} sub={`${totalAll.toLocaleString("en-IN")} total`} tone="success" />
        <StatCard label="Expiring in 7 days" value={totalExpiring.toLocaleString("en-IN")} sub="across all networks" tone={totalExpiring > 50 ? "warning" : "default"} />
        <StatCard label="Wallet balance" value={formatCurrency(totalWallet)} sub={`${networks?.length ?? 0} networks`} tone={walletCritical.length > 0 ? "danger" : walletLow.length > 0 ? "warning" : "default"} />
        <StatCard label="Open complaints" value={(openComplaints ?? 0).toLocaleString("en-IN")} sub={`${pendingJobs ?? 0} jobs queued`} tone={(openComplaints ?? 0) > 10 ? "warning" : "default"} />
      </div>

      {/* Row 2 — today's operations */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Collected today" value={formatCurrency(totalToday)} sub={`Cash ₹${Math.round(cashToday)} · UPI ₹${Math.round(upiToday)}`} tone="default" />
        <StatCard label="Activations today" value={activationsToday.toString()} sub={`${resolvedToday} complaints resolved`} tone="default" />
        <StatCard label="Churn risk" value={(churnRisk ?? 0).toLocaleString("en-IN")} sub="expired 5+ days — call them" tone={(churnRisk ?? 0) > 20 ? "danger" : (churnRisk ?? 0) > 5 ? "warning" : "default"} />
        <StatCard label="Failed jobs today" value={(failedJobsToday ?? 0).toString()} sub="automation failures" tone={(failedJobsToday ?? 0) > 0 ? "danger" : "default"} />
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium">Per-network health</h2>
            <Link
              href="/boss/reports/hathway"
              className="text-xs text-accent hover:underline"
            >
              View all reports →
            </Link>
          </div>
        </CardHeader>
        <CardBody className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wider text-text-muted">
              <tr>
                <Th>Network</Th>
                <Th>Hathway Acct</Th>
                <Th>Active</Th>
                <Th>Inactive</Th>
                <Th>Total</Th>
                <Th>Expiring 7d</Th>
                <Th>Wallet</Th>
                <Th>Last Sync</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(networks ?? []).map((n) => {
                const m = latestByNetwork.get(n.id);
                return (
                  <tr key={n.id} className="hover:bg-surface-2 transition">
                    <Td>{n.name}</Td>
                    <Td mono muted>{n.hathway_account_id}</Td>
                    <Td mono>{m?.active_subscribers?.toLocaleString("en-IN") ?? "—"}</Td>
                    <Td mono muted>{m?.inactive_subscribers?.toLocaleString("en-IN") ?? "—"}</Td>
                    <Td mono>{m?.total_subscribers?.toLocaleString("en-IN") ?? "—"}</Td>
                    <Td mono>
                      {m?.expiring_7d != null ? (
                        <span className={m.expiring_7d > 50 ? "text-warning" : ""}>
                          {m.expiring_7d.toLocaleString("en-IN")}
                        </span>
                      ) : "—"}
                    </Td>
                    <Td mono>{formatCurrency(m?.actual_balance ?? null)}</Td>
                    <Td muted>
                      {m?.fetched_at ? (
                        <span title={new Date(m.fetched_at).toLocaleString()}>
                          {timeSince(m.fetched_at)}
                        </span>
                      ) : (
                        <Badge tone="warning">never</Badge>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardBody>
      </Card>

      {/* Cash collection by employee today */}
      {Object.keys(cashByEmployee).length > 0 && (
        <Card>
          <CardHeader>
            <h2 className="text-sm font-medium">Cash collected today — by employee</h2>
          </CardHeader>
          <CardBody className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wider text-text-muted">
                <tr>
                  <Th>Employee</Th>
                  <Th>Customers</Th>
                  <Th>Cash total</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {Object.values(cashByEmployee).map((e) => (
                  <tr key={e.name} className="hover:bg-surface-2">
                    <Td>{e.name}</Td>
                    <Td mono muted>{e.count}</Td>
                    <Td mono>{formatCurrency(e.total)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardBody>
        </Card>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <h2 className="text-sm font-medium">ARKS data layer</h2>
          </CardHeader>
          <CardBody className="space-y-2 text-sm">
            <Row label="Customers in ARKS DB" value={(arksCustomers ?? 0).toString()} />
            <Row
              label="Hathway data last seen"
              value={
                latestByNetwork.size > 0
                  ? formatDate(
                      Array.from(latestByNetwork.values())
                        .sort((a, b) =>
                          new Date(b.fetched_at).getTime() - new Date(a.fetched_at).getTime()
                        )[0]?.fetched_at
                    )
                  : "no sync yet"
              }
            />
            <Row
              label="Hathway said refreshed at"
              value={
                Array.from(latestByNetwork.values())[0]?.last_refreshed_hathway ?? "—"
              }
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-sm font-medium">Quick actions</h2>
          </CardHeader>
          <CardBody className="space-y-2 text-sm">
            <Link href="/boss/reports/hathway" className="block hover:text-accent">
              → Browse all 44 Hathway reports
            </Link>
            <Link href="/boss/customers" className="block hover:text-accent">
              → Manage customers
            </Link>
            <Link href="/boss/settings" className="block hover:text-accent">
              → Network settings &amp; credentials
            </Link>
            <Link href="/boss/reports" className="block hover:text-accent">
              → Revenue reports
            </Link>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  tone,
  href
}: {
  label: string;
  value: string;
  sub?: string;
  tone: "success" | "warning" | "danger" | "default";
  href?: string;
}) {
  const accent =
    tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning"
        : tone === "danger"
          ? "text-danger"
          : "text-text";
  const inner = (
    <div className={`bg-surface border border-border rounded-lg p-5 ${href ? "hover:border-accent/50 transition" : ""}`}>
      <div className="text-[10px] uppercase tracking-[0.12em] text-text-muted font-medium">{label}</div>
      <div className={`stat-hero-sm mt-2 ${accent}`}>{value}</div>
      {sub ? <div className="mt-1.5 text-xs text-text-muted">{sub}</div> : null}
    </div>
  );
  if (href) return <Link href={href}>{inner}</Link>;
  return inner;
}

function Th({ children }: { children: React.ReactNode }) {
  return <th className="text-left px-5 py-3 font-medium">{children}</th>;
}
function Td({
  children,
  mono,
  muted
}: {
  children: React.ReactNode;
  mono?: boolean;
  muted?: boolean;
}) {
  return (
    <td className={`px-5 py-3 ${mono ? "font-mono" : ""} ${muted ? "text-text-muted" : ""}`}>
      {children}
    </td>
  );
}
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-text-muted">{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

function timeSince(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}
