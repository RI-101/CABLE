import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

/**
 * GET /api/admin/sync-status
 * Returns:
 *   latest_sync_at         — most recent network_metrics fetched_at
 *   staleness_minutes      — minutes since that
 *   queued_jobs            — automation_jobs in 'pending'
 *   in_progress_jobs       — 'processing'
 *   failed_jobs_24h        — 'failed' in last 24h
 *
 * Cheap read — does NOT touch Hathway. Used by SyncStatusBanner.
 */
export const GET = withApi(async () => {
  await requireApiAuth(["boss", "callcenter", "pack_manager", "field"]);
  const supabase = createClient();

  const since24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

  const [latestMetric, queued, inProgress, failed] = await Promise.all([
    supabase
      .from("network_metrics")
      .select("fetched_at")
      .order("fetched_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("automation_jobs")
      .select("*", { count: "exact", head: true })
      .eq("status", "pending"),
    supabase
      .from("automation_jobs")
      .select("*", { count: "exact", head: true })
      .eq("status", "processing"),
    supabase
      .from("automation_jobs")
      .select("*", { count: "exact", head: true })
      .eq("status", "failed")
      .gte("created_at", since24h)
  ]);

  if (latestMetric.error) throw new ApiError(500, "Could not load metrics");

  const latest = latestMetric.data?.fetched_at ?? null;
  const staleness = latest
    ? Math.round((Date.now() - new Date(latest).getTime()) / 60_000)
    : null;

  return ok({
    latest_sync_at: latest,
    staleness_minutes: staleness,
    queued_jobs: queued.count ?? 0,
    in_progress_jobs: inProgress.count ?? 0,
    failed_jobs_24h: failed.count ?? 0
  });
});
