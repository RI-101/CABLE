import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, requireApiAuth, withApi } from "@/lib/api";

/**
 * POST /api/networks/[id]/sync
 * Queues a dashboard_sync job for the given network. Boss-only.
 * customer_id is nullable for sync jobs (migration 015).
 */
export const POST = withApi(
  async (req: NextRequest, { params }: { params: { id: string } }) => {
    const user = await requireApiAuth(["boss"]);
    const supabase = createClient();

    const { data: network, error: netErr } = await supabase
      .from("networks")
      .select("id, name, hathway_username_encrypted, hathway_password_encrypted, is_active")
      .eq("id", params.id)
      .maybeSingle();

    if (netErr || !network) throw new ApiError(404, "Network not found");
    if (!network.is_active) throw new ApiError(400, "Network is inactive");
    if (!network.hathway_username_encrypted || !network.hathway_password_encrypted) {
      throw new ApiError(400, "Hathway credentials not set for this network");
    }

    const { data: job, error: jobErr } = await supabase
      .from("automation_jobs")
      .insert({
        network_id:   network.id,
        job_type:     "dashboard_sync",
        payload:      { source: "manual_sync" },
        triggered_by: user.id,
      })
      .select("id")
      .single();

    if (jobErr || !job) {
      console.error("[sync queue]", jobErr);
      throw new ApiError(500, "Could not queue sync job");
    }

    const info = clientInfo(req);
    await audit({
      actor_user_id: user.id,
      actor_role:    user.role,
      action:        "network.sync.queue",
      entity_type:   "network",
      entity_id:     network.id,
      network_id:    network.id,
      metadata:      { job_id: job.id },
      ip_address:    info.ip,
      user_agent:    info.user_agent,
    });

    return ok({ job_id: job.id, network: network.name }, 201);
  }
);
