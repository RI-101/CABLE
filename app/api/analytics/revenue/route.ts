import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, parseQuery, requireApiAuth, withApi } from "@/lib/api";
import { AnalyticsQuerySchema } from "@/lib/validation";

/**
 * GET /api/analytics/revenue
 *
 * Returns time-bucketed revenue series + per-network breakdown for the
 * boss revenue chart. Day/week/month granularity supported.
 */
export const GET = withApi(async (req: NextRequest) => {
  await requireApiAuth(["boss"]);
  const q = parseQuery(req, AnalyticsQuerySchema);
  const supabase = createClient();

  const now = new Date();
  const defaultFrom = new Date(now);
  defaultFrom.setMonth(defaultFrom.getMonth() - 5);
  defaultFrom.setDate(1);
  const fromIso = q.from ?? defaultFrom.toISOString();
  const toIso = q.to ?? now.toISOString();

  let query = supabase
    .from("payments")
    .select("amount, network_id, created_at, payment_method")
    .gte("created_at", fromIso)
    .lte("created_at", toIso)
    .order("created_at", { ascending: true });

  if (q.network_id) query = query.eq("network_id", q.network_id);

  const { data: payments, error } = await query;
  if (error) {
    console.error("[analytics/revenue]", error);
    throw new ApiError(500, "Could not load revenue data");
  }

  // Network names
  const networkIds = Array.from(new Set((payments ?? []).map((p) => p.network_id)));
  const { data: networks } = await supabase
    .from("networks")
    .select("id, name")
    .in("id", networkIds.length ? networkIds : ["00000000-0000-0000-0000-000000000000"]);
  const nameById = new Map((networks ?? []).map((n) => [n.id, n.name]));

  // Bucket
  function bucketKey(d: Date): string {
    if (q.granularity === "day") return d.toISOString().slice(0, 10);
    if (q.granularity === "week") {
      const monday = new Date(d);
      monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return monday.toISOString().slice(0, 10);
    }
    return d.toISOString().slice(0, 7);
  }

  const buckets: Record<string, Record<string, number>> = {};
  const methodTotals: Record<string, number> = {};
  let total = 0;
  for (const p of payments ?? []) {
    const key = bucketKey(new Date(p.created_at));
    const netName = nameById.get(p.network_id) ?? "Unknown";
    if (!buckets[key]) buckets[key] = { period: key as unknown as number };
    buckets[key]![netName] = (buckets[key]![netName] || 0) + Number(p.amount);
    buckets[key]!.total = (buckets[key]!.total || 0) + Number(p.amount);
    methodTotals[p.payment_method] = (methodTotals[p.payment_method] || 0) + Number(p.amount);
    total += Number(p.amount);
  }

  const series = Object.entries(buckets)
    .map(([period, vals]) => ({ period, ...vals }))
    .sort((a, b) => String(a.period).localeCompare(String(b.period)));

  return ok({
    granularity: q.granularity,
    from: fromIso,
    to: toIso,
    total_revenue: total,
    payment_count: payments?.length ?? 0,
    by_method: methodTotals,
    series,
    networks: networks ?? []
  });
});
