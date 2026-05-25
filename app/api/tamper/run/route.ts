import { createServiceClient } from "@/lib/supabase/service";
import { audit } from "@/lib/audit";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

/**
 * POST /api/tamper/run
 * Runs the tamper detection SQL function for every active network.
 * Boss only. Returns counts per network.
 */
export const POST = withApi(async () => {
  const user = await requireApiAuth(["boss"]);
  const supabase = createServiceClient();

  const { data: networks } = await supabase
    .from("networks")
    .select("id, name")
    .eq("is_active", true);
  if (!networks) throw new ApiError(500, "Could not load networks");

  const runId = crypto.randomUUID();
  const results: Array<{ network: string; flagged: number }> = [];
  for (const n of networks) {
    const { data, error } = await supabase.rpc("run_tamper_detection", {
      p_network_id: n.id,
      p_run_id: runId
    });
    if (error) {
      console.error("[tamper.run]", n.name, error);
      results.push({ network: n.name, flagged: -1 });
    } else {
      results.push({ network: n.name, flagged: Number(data) || 0 });
    }
  }

  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: "tamper.detection.run",
    entity_type: "tamper_run",
    entity_id: runId,
    metadata: { results },
    ip_address: null,
    user_agent: null
  });

  return ok({ run_id: runId, results });
});
