import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, requireApiAuth, withApi } from "@/lib/api";

/**
 * GET /api/packs — list packs with offering status.
 * PATCH /api/packs?id=… body: { is_offering: bool } — boss can hide a pack.
 */
export const GET = withApi(async (req: NextRequest) => {
  await requireApiAuth(["boss", "callcenter", "pack_manager", "field"]);
  const supabase = createClient();
  const networkId = req.nextUrl.searchParams.get("network_id");

  let q = supabase
    .from("plans")
    .select(
      "id, network_id, hathway_plan_code, name, mrp_price, monthly_price, bc_price, sd_count, hd_count, payterm_days, type_label, category, source, is_offering, last_scraped_at"
    )
    .order("mrp_price", { ascending: false, nullsFirst: false });
  if (networkId) q = q.eq("network_id", networkId);

  const { data, error } = await q;
  if (error) throw new ApiError(500, "Could not load packs");
  return ok({ packs: data ?? [] });
});

export const PATCH = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["boss"]);
  const id = req.nextUrl.searchParams.get("id");
  if (!id) throw new ApiError(400, "id query param required");
  const body = (await req.json()) as { is_offering?: boolean };
  if (typeof body.is_offering !== "boolean") {
    throw new ApiError(400, "is_offering boolean required");
  }
  const supabase = createClient();
  const { error } = await supabase
    .from("plans")
    .update({
      is_offering: body.is_offering,
      hidden_by: body.is_offering ? null : user.id,
      hidden_at: body.is_offering ? null : new Date().toISOString()
    })
    .eq("id", id);
  if (error) throw new ApiError(500, "Could not update pack");

  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: body.is_offering ? "pack.offering.on" : "pack.offering.off",
    entity_type: "pack",
    entity_id: id,
    metadata: {},
    ip_address: info.ip,
    user_agent: info.user_agent
  });
  return ok({ ok: true });
});
