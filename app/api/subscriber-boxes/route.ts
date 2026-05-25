import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { SubscriberBoxCreateSchema } from "@/lib/validation";

/**
 * POST /api/subscriber-boxes
 *
 * Add a TV/STB to a customer (Main TV or Secondary). If `is_main=true`
 * and one already exists, this errors — change the existing one first
 * via PATCH (not implemented here yet).
 */
export const POST = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["boss", "callcenter"]);
  const body = await parseJson(req, SubscriberBoxCreateSchema);
  const supabase = createClient();

  const { data: customer, error: cErr } = await supabase
    .from("customers")
    .select("id, network_id, full_name")
    .eq("id", body.customer_id)
    .maybeSingle();
  if (cErr || !customer) throw new ApiError(404, "Customer not found");
  if (user.role !== "boss" && customer.network_id !== user.network_id) {
    throw new ApiError(403, "Customer in another network");
  }

  // If is_main, make sure no existing main TV
  if (body.is_main) {
    const { data: existingMain } = await supabase
      .from("subscriber_boxes")
      .select("id")
      .eq("customer_id", customer.id)
      .eq("is_main", true)
      .maybeSingle();
    if (existingMain) {
      throw new ApiError(409, "Customer already has a Main TV — edit that one instead");
    }
  }

  const insertable = {
    customer_id: customer.id,
    network_id: customer.network_id,
    is_main: body.is_main,
    tv_label: body.tv_label ?? (body.is_main ? "Main TV" : "Secondary TV"),
    stb_number: body.stb_number,
    vc_number: body.vc_number || null,
    boc_number: body.boc_number || null,
    mac_id: body.mac_id || null,
    plan_id: body.plan_id || null,
    current_plan_name: body.current_plan_name || null,
    monthly_amount: body.monthly_amount ?? null,
    status: body.status,
    service_started_at: body.service_started_at || null,
    activation_date: body.activation_date || null,
    plan_expiry: body.plan_expiry || null,
    notes: body.notes || null
  };

  const { data: inserted, error } = await supabase
    .from("subscriber_boxes")
    .insert(insertable)
    .select()
    .single();

  if (error || !inserted) {
    if ((error as { code?: string }).code === "23505") {
      throw new ApiError(409, "STB number already exists in this network");
    }
    console.error("[boxes POST]", error);
    throw new ApiError(500, "Could not add TV");
  }

  // Update secondary_tv_count on parent customer if not main
  if (!body.is_main) {
    await supabase
      .from("customers")
      .update({ secondary_tv_count: (await getSecondaryCount(supabase, customer.id)) })
      .eq("id", customer.id);
  }

  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: body.is_main ? "subscriber_box.main.create" : "subscriber_box.secondary.create",
    entity_type: "subscriber_box",
    entity_id: inserted.id,
    network_id: customer.network_id,
    metadata: { stb_number: body.stb_number, customer_id: customer.id },
    ip_address: info.ip,
    user_agent: info.user_agent
  });

  return ok({ box: inserted }, 201);
});

async function getSecondaryCount(supabase: ReturnType<typeof createClient>, customerId: string) {
  const { count } = await supabase
    .from("subscriber_boxes")
    .select("*", { count: "exact", head: true })
    .eq("customer_id", customerId)
    .eq("is_main", false);
  return count ?? 0;
}

/**
 * GET /api/subscriber-boxes?customer_id=
 */
export const GET = withApi(async (req: NextRequest) => {
  await requireApiAuth(["boss", "callcenter", "field"]);
  const supabase = createClient();
  const customerId = req.nextUrl.searchParams.get("customer_id");

  let query = supabase
    .from("subscriber_boxes")
    .select(
      "id, customer_id, network_id, is_main, tv_label, stb_number, vc_number, boc_number, mac_id, plan_id, current_plan_name, monthly_amount, status, service_started_at, activation_date, plan_expiry, notes, created_at, updated_at"
    )
    .order("is_main", { ascending: false })
    .order("created_at", { ascending: true });

  if (customerId) query = query.eq("customer_id", customerId);

  const { data, error } = await query;
  if (error) {
    console.error("[boxes GET]", error);
    throw new ApiError(500, "Could not load TVs");
  }
  return ok({ boxes: data ?? [] });
});
