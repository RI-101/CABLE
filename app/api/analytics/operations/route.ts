import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

/**
 * GET /api/analytics/operations
 *
 * Operational KPIs for the analytics page:
 *  - automation jobs status distribution
 *  - jobs per type (last 30d)
 *  - complaints status distribution
 *  - complaints resolved-within-SLA rate
 *  - active vs inactive vs expired (live counts)
 */
export const GET = withApi(async () => {
  await requireApiAuth(["boss"]);
  const supabase = createClient();

  const thirty = new Date(Date.now() - 30 * 86400000).toISOString();

  const [jobsAll, jobs30, complaints, customerStatus, latestMetrics, networks] = await Promise.all([
    supabase.from("automation_jobs").select("status, job_type"),
    supabase
      .from("automation_jobs")
      .select("status, job_type, completed_at, created_at, attempts")
      .gte("created_at", thirty),
    supabase
      .from("complaints")
      .select("status, priority, sla_deadline, resolved_at, created_at"),
    supabase.from("customers").select("status"),
    supabase
      .from("network_metrics")
      .select("network_id, active_subscribers, inactive_subscribers, total_subscribers, expiring_7d, actual_balance, fetched_at")
      .order("fetched_at", { ascending: false }),
    supabase.from("networks").select("id, name")
  ]);

  if (jobsAll.error || jobs30.error || complaints.error || customerStatus.error) {
    throw new ApiError(500, "Could not aggregate operations data");
  }

  // Job status distribution (all-time)
  const jobsByStatus: Record<string, number> = {};
  const jobsByType: Record<string, number> = {};
  for (const j of jobsAll.data ?? []) {
    jobsByStatus[j.status] = (jobsByStatus[j.status] || 0) + 1;
    jobsByType[j.job_type] = (jobsByType[j.job_type] || 0) + 1;
  }

  // 30-day jobs durations
  let totalDurMs = 0;
  let durCount = 0;
  for (const j of jobs30.data ?? []) {
    if (j.status === "completed" && j.completed_at && j.created_at) {
      totalDurMs += new Date(j.completed_at).getTime() - new Date(j.created_at).getTime();
      durCount++;
    }
  }

  // Complaints
  const complaintsByStatus: Record<string, number> = {};
  const complaintsByPriority: Record<string, number> = {};
  let slaMet = 0;
  let slaTotal = 0;
  for (const c of complaints.data ?? []) {
    complaintsByStatus[c.status] = (complaintsByStatus[c.status] || 0) + 1;
    complaintsByPriority[c.priority] = (complaintsByPriority[c.priority] || 0) + 1;
    if (c.resolved_at && c.sla_deadline) {
      slaTotal++;
      if (new Date(c.resolved_at) <= new Date(c.sla_deadline)) slaMet++;
    }
  }

  // ARKS-side customer status
  const arksByStatus: Record<string, number> = {};
  for (const c of customerStatus.data ?? []) {
    arksByStatus[c.status] = (arksByStatus[c.status] || 0) + 1;
  }

  // Latest Hathway metric per network
  const seenNet = new Set<string>();
  const latestPerNetwork: Array<{ network_id: string; network_name: string; active: number | null; inactive: number | null; total: number | null; expiring_7d: number | null; wallet: number | null; fetched_at: string }> = [];
  const nameById = new Map((networks.data ?? []).map((n) => [n.id, n.name]));
  for (const m of latestMetrics.data ?? []) {
    if (seenNet.has(m.network_id)) continue;
    seenNet.add(m.network_id);
    latestPerNetwork.push({
      network_id: m.network_id,
      network_name: nameById.get(m.network_id) ?? "Unknown",
      active: m.active_subscribers,
      inactive: m.inactive_subscribers,
      total: m.total_subscribers,
      expiring_7d: m.expiring_7d,
      wallet: m.actual_balance != null ? Number(m.actual_balance) : null,
      fetched_at: m.fetched_at
    });
  }

  return ok({
    jobs: {
      by_status: jobsByStatus,
      by_type: jobsByType,
      avg_completion_ms_30d: durCount > 0 ? Math.round(totalDurMs / durCount) : null,
      total_30d: jobs30.data?.length ?? 0
    },
    complaints: {
      by_status: complaintsByStatus,
      by_priority: complaintsByPriority,
      sla_met: slaMet,
      sla_total: slaTotal,
      sla_rate: slaTotal > 0 ? Math.round((slaMet / slaTotal) * 100) : null
    },
    arks_customers: {
      by_status: arksByStatus,
      total: customerStatus.data?.length ?? 0
    },
    hathway_per_network: latestPerNetwork
  });
});
