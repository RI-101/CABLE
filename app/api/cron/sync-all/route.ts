import type { NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { ApiError, ok, withApi } from "@/lib/api";

/**
 * POST /api/cron/sync-all
 *
 * Idempotent sync-wave trigger. Queues:
 *   - 1 dashboard_sync job per active network
 *   - 4 report_fetch jobs per active network (plan_expiry, top_up_required,
 *     service_status, expired_report)
 *
 * Auth:
 *   - If `CRON_SECRET` env is set: requires `Authorization: Bearer <CRON_SECRET>`
 *     header — Vercel Cron does this automatically with the same env var name.
 *   - Otherwise allows any caller (dev convenience).
 *
 * Returns: { networks_processed, jobs_queued }
 */
const REPORTS_TO_FETCH = [
  "plan_expiry",
  "top_up_required",
  "service_status",
  "expired_report"
] as const;

export const POST = withApi(async (req: NextRequest) => {
  const expected = process.env.CRON_SECRET;
  if (expected) {
    const auth = req.headers.get("authorization") ?? "";
    if (auth !== `Bearer ${expected}`) {
      throw new ApiError(401, "Bad CRON_SECRET");
    }
  }

  const supabase = createServiceClient();

  // Networks with credentials set
  const { data: networks, error: netErr } = await supabase
    .from("networks")
    .select("id, name, hathway_username_encrypted, hathway_password_encrypted")
    .eq("is_active", true);
  if (netErr) throw new ApiError(500, "Could not load networks");

  const eligible = (networks ?? []).filter(
    (n) => n.hathway_username_encrypted && n.hathway_password_encrypted
  );

  let jobsQueued = 0;
  for (const net of eligible) {
    // Find or create a sentinel customer for FK satisfaction
    const { data: anyCust } = await supabase
      .from("customers")
      .select("id")
      .eq("network_id", net.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    let sentinelId: string | undefined = anyCust?.id;
    if (!sentinelId) {
      const { data: s } = await supabase
        .from("customers")
        .insert({
          network_id: net.id,
          full_name: "[SYSTEM] Sync sentinel",
          phone: "0000000000",
          address: "system",
          stb_number: `__sentinel_${net.id.slice(0, 8)}`,
          status: "inactive",
          notes: "Auto-created for sync jobs."
        })
        .select("id")
        .single();
      sentinelId = s?.id;
    }
    if (!sentinelId) continue;

    // dashboard_sync
    await supabase.from("automation_jobs").insert({
      network_id: net.id,
      customer_id: sentinelId,
      job_type: "dashboard_sync",
      payload: { source: "vercel_cron" }
    });
    jobsQueued++;

    // report_fetch per report
    for (const reportType of REPORTS_TO_FETCH) {
      await supabase.from("automation_jobs").insert({
        network_id: net.id,
        customer_id: sentinelId,
        job_type: "report_fetch",
        payload: {
          report_type: reportType,
          days_lookback: 30,
          days_lookahead: 30,
          source: "vercel_cron"
        }
      });
      jobsQueued++;
    }
  }

  return ok({
    networks_processed: eligible.length,
    jobs_queued: jobsQueued,
    triggered_at: new Date().toISOString()
  });
});

// Vercel Cron sends GET requests; alias to POST for that case
export const GET = POST;
