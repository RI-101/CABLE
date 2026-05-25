import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { AutomationTriggerSchema } from "@/lib/validation";

export const POST = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["boss", "callcenter"]);
  const body = await parseJson(req, AutomationTriggerSchema);
  const supabase = createClient();

  const { data: customer, error: custErr } = await supabase
    .from("customers")
    .select("id, network_id, stb_number")
    .eq("id", body.customer_id)
    .maybeSingle();
  if (custErr || !customer) throw new ApiError(404, "Customer not found");
  if (user.role !== "boss" && customer.network_id !== user.network_id) {
    throw new ApiError(403, "Customer is in another network");
  }

  const { data: job, error } = await supabase
    .from("automation_jobs")
    .insert({
      network_id: customer.network_id,
      customer_id: customer.id,
      job_type: "deactivate",
      payload: {
        stb_number: customer.stb_number,
        reason: body.reason ?? "manual"
      },
      triggered_by: user.id
    })
    .select("id")
    .single();

  if (error || !job) {
    console.error("[deactivate]", error);
    throw new ApiError(500, "Could not queue deactivation");
  }

  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: "automation.deactivate.manual",
    entity_type: "automation_job",
    entity_id: job.id,
    network_id: customer.network_id,
    metadata: { customer_id: customer.id, reason: body.reason },
    ip_address: info.ip,
    user_agent: info.user_agent
  });

  return ok({ job_id: job.id }, 201);
});
