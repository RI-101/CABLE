import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { ComplaintCreateSchema } from "@/lib/validation";

export const POST = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["boss", "callcenter"]);
  const body = await parseJson(req, ComplaintCreateSchema);
  const supabase = createClient();

  const { data: customer, error: custErr } = await supabase
    .from("customers")
    .select("id, network_id, full_name")
    .eq("id", body.customer_id)
    .maybeSingle();

  if (custErr || !customer) throw new ApiError(404, "Customer not found");
  if (user.role !== "boss" && customer.network_id !== user.network_id) {
    throw new ApiError(403, "Customer is in another network");
  }

  const { data: complaint, error } = await supabase
    .from("complaints")
    .insert({
      customer_id: customer.id,
      network_id: customer.network_id,
      type: body.type,
      description: body.description,
      priority: body.priority,
      logged_by: user.id
    })
    .select()
    .single();

  if (error || !complaint) {
    console.error("[complaint insert]", error);
    throw new ApiError(500, "Could not create complaint");
  }

  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: "complaint.create",
    entity_type: "complaint",
    entity_id: complaint.id,
    network_id: customer.network_id,
    metadata: { type: body.type, priority: body.priority, customer_id: customer.id },
    ip_address: info.ip,
    user_agent: info.user_agent
  });

  return ok({ complaint }, 201);
});

export const GET = withApi(async (_req: NextRequest) => {
  await requireApiAuth(["boss", "callcenter", "field"]);
  const supabase = createClient();
  const { data, error } = await supabase
    .from("complaints")
    .select(
      "id, customer_id, network_id, type, status, priority, description, sla_deadline, created_at, assigned_to"
    )
    .in("status", ["open", "assigned", "in_progress", "escalated"])
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    console.error("[complaints GET]", error);
    throw new ApiError(500, "Could not load complaints");
  }
  return ok({ complaints: data });
});
