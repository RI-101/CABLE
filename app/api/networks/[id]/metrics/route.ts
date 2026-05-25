import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

/**
 * GET /api/networks/[id]/metrics?limit=30
 * Returns the latest N metric snapshots for a network (most recent first).
 */
export const GET = withApi(
  async (req: NextRequest, { params }: { params: { id: string } }) => {
    await requireApiAuth(["boss", "callcenter"]);
    const supabase = createClient();

    const limit = Math.min(
      Number(req.nextUrl.searchParams.get("limit") ?? "30"),
      365
    );

    const { data, error } = await supabase
      .from("network_metrics")
      .select(
        "fetched_at, actual_balance, inventory_balance, active_subscribers, inactive_subscribers, total_subscribers, expiring_7d, free_inventories, purge_inventories, last_refreshed_hathway, source"
      )
      .eq("network_id", params.id)
      .order("fetched_at", { ascending: false })
      .limit(limit);

    if (error) {
      console.error("[metrics GET]", error);
      throw new ApiError(500, "Could not load metrics");
    }

    return ok({ network_id: params.id, metrics: data ?? [] });
  }
);
