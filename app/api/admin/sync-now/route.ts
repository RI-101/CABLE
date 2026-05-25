import { createServiceClient } from "@/lib/supabase/service";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

/**
 * POST /api/admin/sync-now
 * Manually queues a sync wave: dashboard_sync per network + a
 * customer_master_sync if last one was > 12h ago.
 * Boss only.
 */
export const POST = withApi(async () => {
  const user = await requireApiAuth(["boss"]);
  const supabase = createServiceClient();

  const { data: networks } = await supabase
    .from("networks")
    .select("id, name, hathway_username_encrypted, hathway_password_encrypted")
    .eq("is_active", true);

  const eligible = (networks ?? []).filter(
    (n) => n.hathway_username_encrypted && n.hathway_password_encrypted
  );

  // Throttle: skip if a sync was already queued in the last 2 minutes
  const twoMinAgo = new Date(Date.now() - 2 * 60_000).toISOString();
  const { count: recent } = await supabase
    .from("automation_jobs")
    .select("*", { count: "exact", head: true })
    .in("status", ["pending", "processing"])
    .gte("created_at", twoMinAgo);

  if ((recent ?? 0) > 0) {
    return ok({
      jobs_queued: 0,
      message: `Already ${recent} jobs in flight — try again in a minute`
    });
  }

  let queued = 0;
  for (const net of eligible) {
    const { data: cust } = await supabase
      .from("customers")
      .select("id")
      .eq("network_id", net.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    let cid = cust?.id;
    if (!cid) {
      const { data: s } = await supabase
        .from("customers")
        .insert({
          network_id: net.id,
          full_name: "[SYSTEM] Sync sentinel",
          phone: "0000000000",
          address: "system",
          stb_number: `__sentinel_${net.id.slice(0, 8)}`,
          status: "inactive"
        })
        .select("id")
        .single();
      cid = s?.id;
    }
    if (!cid) continue;
    await supabase.from("automation_jobs").insert({
      network_id: net.id,
      customer_id: cid,
      job_type: "dashboard_sync",
      payload: { source: "manual_boss_sync_now", triggered_by: user.id }
    });
    queued++;
  }

  return ok({ jobs_queued: queued, networks_processed: eligible.length });
});
