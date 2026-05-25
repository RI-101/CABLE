import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

/**
 * GET /api/plans?network_id=&category=
 *
 * Returns the plan catalog grouped by category.
 */
export const GET = withApi(async (req: NextRequest) => {
  await requireApiAuth(["boss", "callcenter", "field"]);
  const supabase = createClient();
  const networkId = req.nextUrl.searchParams.get("network_id");
  const category = req.nextUrl.searchParams.get("category");

  let query = supabase
    .from("plans")
    .select("id, network_id, hathway_plan_code, name, monthly_price, category, is_active")
    .eq("is_active", true)
    .order("monthly_price", { ascending: true });

  if (networkId) query = query.eq("network_id", networkId);
  if (category) query = query.eq("category", category);

  const { data, error } = await query;
  if (error) {
    console.error("[plans]", error);
    throw new ApiError(500, "Could not load plans");
  }

  return ok({ plans: data ?? [] });
});
