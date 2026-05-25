import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SyncButton } from "./SyncButton";
import { formatCurrency } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hathway Reports — ARKS" };

const CATEGORY_LABELS: Record<string, string> = {
  customer: "Customer data",
  subscription: "Subscriptions & plans",
  transaction: "Transactions",
  finance: "Finance",
  bulk: "Bulk operations",
  support: "Support",
  admin: "Admin",
  inventory: "Inventory",
  index: "Index pages",
  other: "Other"
};

export default async function HathwayReportsPage() {
  await requireRole(["boss"]);
  const supabase = createClient();

  const [{ data: networks }, { data: reports }] = await Promise.all([
    supabase.from("networks").select("id, name, hathway_account_id").order("name"),
    supabase
      .from("hathway_reports_catalog")
      .select("name, url_path, category, description, scrape_priority")
      .order("scrape_priority")
      .order("name")
  ]);

  // Latest metric snapshot per network
  const latest: Record<string, {
    fetched_at: string;
    actual_balance: number | null;
    active_subscribers: number | null;
    total_subscribers: number | null;
    expiring_7d: number | null;
  }> = {};
  for (const n of networks ?? []) {
    const { data } = await supabase
      .from("network_metrics")
      .select("fetched_at, actual_balance, active_subscribers, total_subscribers, expiring_7d")
      .eq("network_id", n.id)
      .order("fetched_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data) {
      latest[n.id] = {
        ...data,
        actual_balance: data.actual_balance != null ? Number(data.actual_balance) : null
      };
    }
  }

  // Group catalog by category
  const byCategory: Record<string, typeof reports> = {};
  for (const r of reports ?? []) {
    const cat = r.category || "other";
    if (!byCategory[cat]) byCategory[cat] = [];
    byCategory[cat]!.push(r);
  }
  const orderedCats = Object.keys(byCategory).sort((a, b) => {
    const order = ["customer", "subscription", "finance", "transaction", "bulk", "inventory", "support", "admin", "index", "other"];
    return order.indexOf(a) - order.indexOf(b);
  });

  return (
    <div className="p-6 lg:p-8 space-y-8 max-w-7xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Hathway Reports</h1>
        <p className="text-sm text-text-muted mt-1">
          {reports?.length ?? 0} reports mapped from the Hathway Connect portal.
          Sync any network to pull fresh dashboard data; deep report scraping
          is configured for the high-priority entries.
        </p>
      </header>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Live dashboard metrics per network</h2>
        </CardHeader>
        <CardBody className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wider text-text-muted">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Network</th>
                <th className="text-left px-5 py-3 font-medium">Active</th>
                <th className="text-left px-5 py-3 font-medium">Total</th>
                <th className="text-left px-5 py-3 font-medium">Expiring 7d</th>
                <th className="text-left px-5 py-3 font-medium">Wallet</th>
                <th className="text-left px-5 py-3 font-medium">Synced</th>
                <th className="text-left px-5 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(networks ?? []).map((n) => {
                const m = latest[n.id];
                return (
                  <tr key={n.id} className="hover:bg-surface-2 transition">
                    <td className="px-5 py-3">
                      <div>{n.name}</div>
                      <div className="text-xs text-text-muted font-mono">
                        {n.hathway_account_id}
                      </div>
                    </td>
                    <td className="px-5 py-3 font-mono">
                      {m?.active_subscribers?.toLocaleString("en-IN") ?? "—"}
                    </td>
                    <td className="px-5 py-3 font-mono">
                      {m?.total_subscribers?.toLocaleString("en-IN") ?? "—"}
                    </td>
                    <td className="px-5 py-3 font-mono">
                      {m?.expiring_7d != null ? (
                        <span className={m.expiring_7d > 50 ? "text-warning" : ""}>
                          {m.expiring_7d.toLocaleString("en-IN")}
                        </span>
                      ) : "—"}
                    </td>
                    <td className="px-5 py-3 font-mono">
                      {formatCurrency(m?.actual_balance ?? null)}
                    </td>
                    <td className="px-5 py-3 text-text-muted text-xs">
                      {m?.fetched_at
                        ? new Date(m.fetched_at).toLocaleString("en-IN", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit"
                          })
                        : <Badge tone="warning">never</Badge>}
                    </td>
                    <td className="px-5 py-3">
                      <SyncButton networkId={n.id} networkName={n.name} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardBody>
      </Card>

      <div className="space-y-6">
        {orderedCats.map((cat) => {
          const items = byCategory[cat] ?? [];
          if (items.length === 0) return null;
          return (
            <Card key={cat}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-medium">
                    {CATEGORY_LABELS[cat] ?? cat}{" "}
                    <span className="text-text-muted">({items.length})</span>
                  </h2>
                  <div className="text-xs text-text-muted">
                    Priority {Math.min(...items.map((r) => r.scrape_priority ?? 5))} -{" "}
                    {Math.max(...items.map((r) => r.scrape_priority ?? 5))}
                  </div>
                </div>
              </CardHeader>
              <CardBody className="p-0">
                <ul className="divide-y divide-border">
                  {items.map((r) => (
                    <li
                      key={r.url_path}
                      className="px-5 py-2.5 flex items-center justify-between text-sm hover:bg-surface-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate">{r.name}</div>
                        <div className="text-xs text-text-muted font-mono mt-0.5 truncate">
                          {r.url_path}
                        </div>
                      </div>
                      <PriorityBadge p={r.scrape_priority ?? 5} />
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function PriorityBadge({ p }: { p: number }) {
  if (p <= 1) return <Badge tone="success">P1</Badge>;
  if (p <= 2) return <Badge tone="accent">P2</Badge>;
  if (p <= 3) return <Badge tone="default">P3</Badge>;
  return <Badge tone="default">P{p}</Badge>;
}
