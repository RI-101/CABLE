import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PacksClient } from "./PacksClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Packs — ARKS" };

export default async function PacksPage() {
  await requireRole(["boss"]);
  const supabase = createClient();

  const [{ data: networks }, { data: plans }] = await Promise.all([
    supabase.from("networks").select("id, name").order("name"),
    supabase
      .from("plans")
      .select(
        "id, network_id, hathway_plan_code, name, mrp_price, monthly_price, bc_price, sd_count, hd_count, payterm_days, type_label, category, source, is_offering, last_scraped_at"
      )
      .eq("source", "hathway_scrape")
      .order("mrp_price", { ascending: false, nullsFirst: false })
  ]);

  // Dedupe by (code, payterm) — we have the same packs mirrored across 3 networks
  const seen = new Set<string>();
  const deduped = (plans ?? []).filter((p) => {
    const k = `${p.hathway_plan_code}__${p.payterm_days}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const offering = deduped.filter((p) => p.is_offering).length;
  const hidden = deduped.filter((p) => !p.is_offering).length;
  const latest = deduped
    .map((p) => p.last_scraped_at)
    .filter(Boolean)
    .sort()
    .pop();

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-7xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Packs</h1>
        <p className="text-sm text-text-muted mt-1">
          {deduped.length} packs · {offering} offering · {hidden} hidden.
          Hathway is the source of truth — packs are scraped live, you can only
          toggle which ones to actively offer.
        </p>
      </header>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-sm font-medium">Available packs</h2>
            {latest ? (
              <Badge tone="success">
                Last scraped{" "}
                {new Date(latest).toLocaleString("en-IN", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit"
                })}
              </Badge>
            ) : (
              <Badge tone="warning">No live scrape yet — run extractor</Badge>
            )}
          </div>
        </CardHeader>
        <CardBody>
          <PacksClient
            packs={deduped as Parameters<typeof PacksClient>[0]["packs"]}
            networks={networks ?? []}
          />
        </CardBody>
      </Card>
    </div>
  );
}
