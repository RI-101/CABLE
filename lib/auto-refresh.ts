import { createServiceClient } from "@/lib/supabase/service";

const DEFAULT_STALE_MS = 60 * 60 * 1000; // 1 hour

interface QueueOptions {
  force?: boolean;       // skip staleness check — always queue (used on login)
  staleMs?: number;      // how old data must be before queuing (default 1hr)
  networkId?: string;    // restrict to one network (callcenter/field)
  source?: string;       // label written to job payload for debugging
}

/**
 * Queues dashboard_sync jobs for networks whose data is stale.
 *
 * Called in two places:
 *   1. loginAction — force=true so every login triggers a fresh pull
 *   2. Boss dashboard page — stale check, queues if metrics > 1hr old
 *
 * Safe to call concurrently: per-network dedup prevents pile-up.
 */
export async function maybeQueueRefresh(
  opts: QueueOptions = {}
): Promise<{ queued: boolean; reason: string }> {
  const {
    force = false,
    staleMs = DEFAULT_STALE_MS,
    networkId,
    source = "auto_refresh",
  } = opts;

  try {
    const supabase = createServiceClient();

    let netQuery = supabase
      .from("networks")
      .select("id, name, hathway_username_encrypted, hathway_password_encrypted")
      .eq("is_active", true);
    if (networkId) netQuery = netQuery.eq("id", networkId);

    const { data: networks } = await netQuery;
    const eligible = (networks ?? []).filter(
      (n) => n.hathway_username_encrypted && n.hathway_password_encrypted
    );
    if (eligible.length === 0) {
      return { queued: false, reason: "no networks with credentials" };
    }

    let queued = 0;
    for (const net of eligible) {
      // Staleness check (skipped when force=true)
      if (!force) {
        const { data: latest } = await supabase
          .from("network_metrics")
          .select("fetched_at")
          .eq("network_id", net.id)
          .order("fetched_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (latest?.fetched_at) {
          const age = Date.now() - new Date(latest.fetched_at).getTime();
          if (age < staleMs) continue;
        }
      }

      // Per-network dedup: skip if a sync is already in flight
      const { count: pending } = await supabase
        .from("automation_jobs")
        .select("*", { count: "exact", head: true })
        .eq("network_id", net.id)
        .eq("job_type", "dashboard_sync")
        .in("status", ["pending", "processing", "retrying"]);
      if ((pending ?? 0) > 0) continue;

      await supabase.from("automation_jobs").insert({
        network_id: net.id,
        job_type: "dashboard_sync",
        payload: { source },
      });
      queued++;
    }

    const reason =
      queued > 0
        ? `queued ${queued} dashboard_sync jobs (${source})`
        : "all networks fresh or already syncing";
    return { queued: queued > 0, reason };
  } catch (e) {
    console.error("[auto-refresh]", e);
    return { queued: false, reason: `error: ${(e as Error).message}` };
  }
}
