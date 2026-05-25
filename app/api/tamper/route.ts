import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { TamperReviewSchema } from "@/lib/validation";

/**
 * GET /api/tamper?network_id=&status=
 * Returns tamper_log rows hydrated with customer info.
 */
export const GET = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["boss", "pack_manager"]);
  const supabase = createClient();
  const networkId = req.nextUrl.searchParams.get("network_id");
  const status = req.nextUrl.searchParams.get("status");

  let q = supabase
    .from("tamper_log")
    .select(
      `id, customer_id, network_id, detected_at, hathway_status,
       arks_last_activation_at, days_without_activation, status,
       reviewed_by, reviewed_at, notes,
       customers(full_name, phone, stb_number, area, current_plan),
       networks(name),
       reviewer:users!reviewed_by(full_name)`
    )
    .order("detected_at", { ascending: false })
    .limit(500);

  // pack_manager is scoped to their own network only
  if (user.role === "pack_manager" && user.network_id) {
    q = q.eq("network_id", user.network_id);
  } else {
    if (networkId) q = q.eq("network_id", networkId);
  }
  if (status) q = q.eq("status", status);

  const { data, error } = await q;
  if (error) throw new ApiError(500, "Could not load tamper log");
  return ok({ tampers: data ?? [] });
});

/**
 * POST /api/tamper — review (dismiss or confirm) a tamper alert.
 * Boss: can dismiss or confirm any network.
 * Pack manager: can dismiss only, scoped to their own network.
 */
export const POST = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["boss", "pack_manager"]);
  const body = await parseJson(req, TamperReviewSchema);
  const supabase = createServiceClient();

  const { data: tamper, error: getErr } = await supabase
    .from("tamper_log")
    .select("id, customer_id, network_id")
    .eq("id", body.tamper_log_id)
    .maybeSingle();
  if (getErr || !tamper) throw new ApiError(404, "Tamper alert not found");

  // pack_manager can only act on their own network and can only dismiss
  if (user.role === "pack_manager") {
    if (tamper.network_id !== user.network_id) throw new ApiError(403, "Not your network");
    if (body.action === "confirm") throw new ApiError(403, "Only boss can confirm tamper");
  }

  const newStatus = body.action === "confirm" ? "confirmed" : "dismissed";

  await supabase
    .from("tamper_log")
    .update({
      status: newStatus,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
      notes: body.notes ?? null
    })
    .eq("id", tamper.id);

  // Update customer flag
  if (body.action === "dismiss") {
    await supabase
      .from("customers")
      .update({
        tamper_flag: false,
        tamper_status: "dismissed",
        tamper_notes: body.notes ?? null
      })
      .eq("id", tamper.customer_id);
  } else {
    await supabase
      .from("customers")
      .update({
        tamper_status: "confirmed",
        tamper_notes: body.notes ?? null,
        locked_for_review: true
      })
      .eq("id", tamper.customer_id);
  }

  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: `tamper.${body.action}`,
    entity_type: "tamper_log",
    entity_id: tamper.id,
    network_id: tamper.network_id,
    metadata: { notes: body.notes },
    ip_address: info.ip,
    user_agent: info.user_agent
  });

  return ok({ ok: true, status: newStatus });
});

/**
 * POST /api/tamper/run — manual trigger of tamper detection (boss only).
 * Calls the SQL function run_tamper_detection() per network.
 */
