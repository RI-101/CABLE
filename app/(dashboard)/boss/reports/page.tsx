import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports — ARKS" };

export default async function BossReportsPage() {
  await requireRole(["boss"]);
  const supabase = createClient();

  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
  const today = new Date().toISOString().split("T")[0];
  const thirtyDaysOut = new Date(Date.now() + 30 * 86400000).toISOString().split("T")[0];

  const [
    { data: networks },
    { data: payments },
    { data: tampers },
    { data: upcomingRenewals }
  ] = await Promise.all([
    supabase.from("networks").select("id, name").order("name"),
    supabase.from("payments").select("amount, network_id").gte("created_at", monthStart),
    supabase
      .from("tamper_log")
      .select(`id, customer_id, network_id, detected_at, status, hathway_status,
               arks_last_activation_at, days_without_activation, notes, reviewed_at,
               customers(full_name, phone, stb_number, current_plan),
               networks(name),
               reviewer:users!reviewed_by(full_name)`)
      .order("detected_at", { ascending: false })
      .limit(200),
    supabase.from("customers").select("plan_expiry, monthly_amount, network_id")
      .eq("status", "active")
      .gte("plan_expiry", today)
      .lte("plan_expiry", thirtyDaysOut)
  ]);

  // Group renewals by week (0=this week, 1=next week, 2=week after, 3=week 4)
  const weekBuckets: { label: string; count: number; expected: number }[] = [
    { label: "This week", count: 0, expected: 0 },
    { label: "Next week", count: 0, expected: 0 },
    { label: "Week 3", count: 0, expected: 0 },
    { label: "Week 4", count: 0, expected: 0 },
  ];
  for (const r of upcomingRenewals ?? []) {
    if (!r.plan_expiry) continue;
    const daysOut = Math.ceil((new Date(r.plan_expiry).getTime() - Date.now()) / 86400000);
    const week = Math.min(Math.floor(daysOut / 7), 3);
    weekBuckets[week].count += 1;
    weekBuckets[week].expected += Number(r.monthly_amount) || 0;
  }
  const forecastTotal = weekBuckets.reduce((s, w) => s + w.expected, 0);

  const byNet: Record<string, number> = {};
  let total = 0;
  for (const p of payments ?? []) {
    const a = Number(p.amount) || 0;
    total += a;
    byNet[p.network_id] = (byNet[p.network_id] || 0) + a;
  }

  const suspectedTampers = (tampers ?? []).filter((t) => t.status === "suspected");
  const dismissedTampers = (tampers ?? []).filter((t) => t.status === "dismissed");
  const confirmedTampers = (tampers ?? []).filter((t) => t.status === "confirmed");

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-4xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Reports</h1>
        <p className="text-sm text-text-muted mt-1">Revenue and tamper audit log.</p>
      </header>

      {/* Revenue forecast */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium">Revenue forecast — next 30 days</h2>
            <span className="text-xs text-text-muted font-mono">{formatCurrency(forecastTotal)} total expected</span>
          </div>
        </CardHeader>
        <CardBody className="space-y-3">
          {weekBuckets.map((w) => (
            <div key={w.label} className="flex items-center justify-between text-sm">
              <div className="text-text-muted">{w.label}</div>
              <div className="flex items-center gap-4">
                <span className="text-xs text-text-muted">{w.count} customers</span>
                <span className="font-mono">{formatCurrency(w.expected)}</span>
              </div>
            </div>
          ))}
          <p className="text-xs text-text-muted pt-1">
            Based on active customers&apos; plan expiry dates and their monthly amounts. Customers with no monthly amount set are excluded.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Revenue this month</h2>
        </CardHeader>
        <CardBody className="space-y-4">
          <div className="text-3xl font-mono">{formatCurrency(total)}</div>
          <div className="space-y-2">
            {(networks ?? []).map((n) => (
              <div key={n.id} className="flex items-center justify-between text-sm">
                <span className="text-text-muted">{n.name}</span>
                <span className="font-mono">{formatCurrency(byNet[n.id] || 0)}</span>
              </div>
            ))}
          </div>
        </CardBody>
      </Card>

      {/* Tamper audit — full log visible only to boss */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-sm font-medium">Tamper audit log</h2>
            <div className="flex gap-3 text-xs text-text-muted">
              {suspectedTampers.length > 0 && (
                <span className="text-danger font-medium">{suspectedTampers.length} pending</span>
              )}
              {dismissedTampers.length > 0 && <span>{dismissedTampers.length} dismissed</span>}
              {confirmedTampers.length > 0 && <span className="text-warning">{confirmedTampers.length} confirmed</span>}
            </div>
          </div>
          <p className="text-xs text-text-muted mt-1">
            Flags raised when a customer&apos;s Hathway expiry date differs from what ARKS recorded.
            Dismissed records are retained here permanently.
          </p>
        </CardHeader>
        <CardBody className="p-0">
          {!tampers || tampers.length === 0 ? (
            <div className="px-5 py-8 text-center text-text-muted text-sm">No tamper alerts on record.</div>
          ) : (
            <ul className="divide-y divide-border">
              {(tampers ?? []).map((t) => {
                const cust = (t as { customers?: { full_name?: string; stb_number?: string; current_plan?: string } }).customers;
                const net = (t as { networks?: { name?: string } }).networks;
                const reviewer = (t as { reviewer?: { full_name?: string } }).reviewer;
                const tone =
                  t.status === "suspected" ? "danger" :
                  t.status === "confirmed" ? "warning" : "default";
                return (
                  <li key={t.id} className="px-5 py-3 text-sm">
                    <div className="flex items-start justify-between gap-4 flex-wrap">
                      <div className="space-y-0.5">
                        <div className="font-medium">{cust?.full_name}</div>
                        <div className="text-xs text-text-muted font-mono">
                          STB {cust?.stb_number} · {net?.name} · Plan {cust?.current_plan ?? "—"}
                        </div>
                        <div className="text-xs text-text-muted">
                          Detected: {new Date(t.detected_at).toLocaleString("en-IN")}
                          {t.days_without_activation != null && (
                            <> · <span className="text-danger">{t.days_without_activation}d active on Hathway without ARKS record</span></>
                          )}
                        </div>
                        {t.status !== "suspected" && (
                          <div className="text-xs text-text-muted">
                            {t.status === "dismissed" ? "Dismissed" : "Confirmed"} by{" "}
                            <span className="text-text">{reviewer?.full_name ?? "unknown"}</span>
                            {t.reviewed_at && <> on {new Date(t.reviewed_at).toLocaleDateString("en-IN")}</>}
                            {t.notes && <> — &quot;{t.notes}&quot;</>}
                          </div>
                        )}
                      </div>
                      <Badge tone={tone}>{t.status}</Badge>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
