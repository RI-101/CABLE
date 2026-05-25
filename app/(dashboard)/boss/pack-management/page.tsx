import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PackMgmtClient } from "./PackMgmtClient";
import { PackCatalogTable } from "./PackCatalogTable";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pack Management — ARKS" };

export default async function PackManagementPage() {
  await requireRole(["boss"]);
  const supabase = createClient();

  const [networksResp, plansResp, boxesResp] = await Promise.all([
    supabase.from("networks").select("id, name, hathway_account_id").order("name"),
    supabase
      .from("plans")
      .select(
        "id, network_id, hathway_plan_code, name, mrp_price, monthly_price, bc_price, sd_count, hd_count, payterm_days, type_label, category, source, last_scraped_at"
      )
      .eq("is_active", true)
      .order("mrp_price", { ascending: false, nullsFirst: false }),
    supabase
      .from("subscriber_boxes")
      .select(
        `id, customer_id, network_id, is_main, tv_label,
         stb_number, vc_number, boc_number, mac_id,
         current_plan_name, monthly_amount, status,
         service_started_at, activation_date, plan_expiry,
         plan_id, plans(name, monthly_price),
         customers(full_name, phone, networks(name))`
      )
      .order("is_main", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500)
  ]);

  const networks = networksResp.data ?? [];
  const plans = plansResp.data ?? [];
  const boxes = boxesResp.data ?? [];

  // For the catalog, dedupe across networks (same pack mirrored)
  const seenCodes = new Set<string>();
  const dedupedPlans = plans.filter((p) => {
    const key = `${p.hathway_plan_code}__${p.payterm_days}`;
    if (seenCodes.has(key)) return false;
    seenCodes.add(key);
    return true;
  });

  const scrapedPlans = dedupedPlans.filter((p) => p.source === "hathway_scrape");
  const seedPlans = dedupedPlans.filter((p) => p.source !== "hathway_scrape");

  // Status distribution
  const byStatus: Record<string, number> = {};
  let mainCount = 0;
  let secondaryCount = 0;
  const today = new Date().toISOString().slice(0, 10);
  const in7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  let expiringSoon = 0;
  let expired = 0;
  for (const b of boxes) {
    byStatus[b.status] = (byStatus[b.status] || 0) + 1;
    if (b.is_main) mainCount++;
    else secondaryCount++;
    if (b.plan_expiry) {
      if (b.plan_expiry < today) expired++;
      else if (b.plan_expiry <= in7) expiringSoon++;
    }
  }

  const latestScrape = scrapedPlans
    .map((p) => p.last_scraped_at)
    .filter(Boolean)
    .sort()
    .pop();

  return (
    <div className="p-6 lg:p-8 space-y-8 max-w-7xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Pack Management</h1>
        <p className="text-sm text-text-muted mt-1">
          Per-TV lifecycle + the full Hathway pack catalog with live pricing.
        </p>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Total TVs registered" value={boxes.length.toString()} sub={`${mainCount} main · ${secondaryCount} secondary`} />
        <Kpi label="Active TVs" value={(byStatus.active ?? 0).toString()} tone="success" />
        <Kpi label="Expiring in 7 days" value={expiringSoon.toString()} tone={expiringSoon > 0 ? "warning" : "default"} />
        <Kpi label="Expired / overdue" value={expired.toString()} tone={expired > 0 ? "danger" : "default"} />
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-sm font-medium">
                Hathway pack catalog
              </h2>
              <p className="text-xs text-text-muted mt-1">
                {scrapedPlans.length} unique packs scraped live from Hathway portal · {seedPlans.length} placeholder plans
              </p>
            </div>
            {latestScrape ? (
              <Badge tone="success">
                Last scraped {new Date(latestScrape).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
              </Badge>
            ) : (
              <Badge tone="warning">Run extract_packs to populate</Badge>
            )}
          </div>
        </CardHeader>
        <CardBody className="p-0">
          {scrapedPlans.length === 0 ? (
            <div className="px-5 py-10 text-center text-text-muted text-sm">
              No scraped packs yet. Run{" "}
              <code className="font-mono text-xs">.venv/bin/python automation/test_and_extract_packs.py</code>{" "}
              to populate.
            </div>
          ) : (
            <PackCatalogTable plans={scrapedPlans} />
          )}
        </CardBody>
      </Card>

      <PackMgmtClient
        boxes={boxes as Parameters<typeof PackMgmtClient>[0]["boxes"]}
        networks={networks}
        plans={plans}
      />
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  tone = "default"
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "success" | "warning" | "danger" | "default";
}) {
  const accent =
    tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning"
        : tone === "danger"
          ? "text-danger"
          : "text-text";
  return (
    <div className="bg-surface border border-border rounded-lg p-5">
      <div className="text-[10px] uppercase tracking-[0.12em] text-text-muted font-medium">{label}</div>
      <div className={`stat-hero-sm mt-2 ${accent}`}>{value}</div>
      {sub ? <div className="mt-1.5 text-xs text-text-muted">{sub}</div> : null}
    </div>
  );
}
