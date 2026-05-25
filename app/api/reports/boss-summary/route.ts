import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

export const GET = withApi(async () => {
  await requireApiAuth(["boss"]);
  const supabase = createClient();
  const today = new Date().toISOString().slice(0, 10);
  const in7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

  const [active, expiringSoon, openComplaints, queuedJobs, networks, revenueRows] = await Promise.all([
    supabase.from("customers").select("*", { count: "exact", head: true }).eq("status", "active"),
    supabase
      .from("customers")
      .select("*", { count: "exact", head: true })
      .gte("plan_expiry", today)
      .lte("plan_expiry", in7),
    supabase
      .from("complaints")
      .select("*", { count: "exact", head: true })
      .in("status", ["open", "assigned", "in_progress", "escalated"]),
    supabase
      .from("automation_jobs")
      .select("*", { count: "exact", head: true })
      .in("status", ["pending", "processing", "retrying"]),
    supabase
      .from("networks")
      .select("id, name, hathway_account_id, is_active")
      .order("name"),
    supabase
      .from("payments")
      .select("amount, network_id")
      .gte("created_at", monthStart)
  ]);

  if (revenueRows.error) {
    console.error("[boss-summary]", revenueRows.error);
    throw new ApiError(500, "Could not load summary");
  }

  const revenueByNetwork: Record<string, number> = {};
  let totalRevenue = 0;
  for (const row of revenueRows.data ?? []) {
    const amt = Number(row.amount) || 0;
    totalRevenue += amt;
    revenueByNetwork[row.network_id] = (revenueByNetwork[row.network_id] || 0) + amt;
  }

  return ok({
    counts: {
      active_customers: active.count ?? 0,
      expiring_soon: expiringSoon.count ?? 0,
      open_complaints: openComplaints.count ?? 0,
      queued_jobs: queuedJobs.count ?? 0
    },
    revenue: {
      month_to_date: totalRevenue,
      by_network: revenueByNetwork
    },
    networks: networks.data ?? []
  });
});
