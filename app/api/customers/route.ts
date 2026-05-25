import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import {
  ApiError,
  clientInfo,
  ok,
  parseJson,
  parseQuery,
  requireApiAuth,
  withApi
} from "@/lib/api";
import { CustomerCreateSchema, CustomerSearchSchema } from "@/lib/validation";

export const POST = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["boss", "callcenter"]);
  const body = await parseJson(req, CustomerCreateSchema);

  // Non-boss must create only inside their own network
  if (user.role !== "boss" && body.network_id !== user.network_id) {
    throw new ApiError(403, "Cannot create customer in another network");
  }

  const supabase = createClient();
  const insertable = {
    ...body,
    whatsapp: body.whatsapp || null,
    area: body.area || null,
    vc_number: body.vc_number || null,
    current_plan: body.current_plan || null,
    plan_expiry: body.plan_expiry || null,
    notes: body.notes || null
  };

  const { data, error } = await supabase
    .from("customers")
    .insert(insertable)
    .select()
    .single();

  if (error) {
    if (error.code === "23505") throw new ApiError(409, "STB number already exists in this network");
    console.error("[customers POST]", error);
    throw new ApiError(500, "Could not create customer");
  }

  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: "customer.create",
    entity_type: "customer",
    entity_id: data.id,
    network_id: data.network_id,
    metadata: { stb_number: data.stb_number, full_name: data.full_name },
    ip_address: info.ip,
    user_agent: info.user_agent
  });

  return ok({ customer: data }, 201);
});

export const GET = withApi(async (req: NextRequest) => {
  await requireApiAuth(["boss", "callcenter", "field"]);
  const query = parseQuery(req, CustomerSearchSchema);
  const supabase = createClient();

  let q = supabase
    .from("customers")
    .select(
      "id, network_id, full_name, phone, whatsapp, address, area, stb_number, vc_number, current_plan, plan_expiry, status, monthly_amount, last_recharge_date, last_recharge_amount"
    )
    .order("created_at", { ascending: false })
    .limit(query.limit);

  if (query.network_id) q = q.eq("network_id", query.network_id);
  if (query.status) q = q.eq("status", query.status);

  if (query.q) {
    const term = query.q.trim();
    // Search across name / phone / stb_number / vc_number
    q = q.or(
      [
        `full_name.ilike.%${term}%`,
        `phone.ilike.%${term}%`,
        `stb_number.ilike.%${term}%`,
        `vc_number.ilike.%${term}%`
      ].join(",")
    );
  }

  const { data, error } = await q;
  if (error) {
    console.error("[customers GET]", error);
    throw new ApiError(500, "Could not load customers");
  }
  return ok({ customers: data });
});
