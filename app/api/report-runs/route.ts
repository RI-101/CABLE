import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

/**
 * GET /api/report-runs?network_id=&report_type=&limit=
 *
 * Returns recent report_run snapshots. Boss + CC only.
 */
export const GET = withApi(async (req: NextRequest) => {
  await requireApiAuth(["boss", "callcenter"]);
  const supabase = createClient();
  const networkId = req.nextUrl.searchParams.get("network_id");
  const reportType = req.nextUrl.searchParams.get("report_type");
  const limit = Math.min(
    Number(req.nextUrl.searchParams.get("limit") ?? "50"),
    200
  );

  let q = supabase
    .from("report_runs")
    .select(
      "id, network_id, report_type, report_url, status, row_count, headers, rows, error_message, triggered_at, started_at, completed_at, duration_ms"
    )
    .order("triggered_at", { ascending: false })
    .limit(limit);

  if (networkId) q = q.eq("network_id", networkId);
  if (reportType) q = q.eq("report_type", reportType);

  const { data, error } = await q;
  if (error) {
    console.error("[report-runs]", error);
    throw new ApiError(500, "Could not load report runs");
  }

  // hydrate with network name
  const networkIds = Array.from(new Set((data ?? []).map((r) => r.network_id)));
  const { data: nets } = networkIds.length
    ? await supabase.from("networks").select("id, name").in("id", networkIds)
    : { data: [] };
  const nameMap = new Map((nets ?? []).map((n) => [n.id, n.name]));

  return ok({
    runs: (data ?? []).map((r) => ({ ...r, network_name: nameMap.get(r.network_id) ?? null }))
  });
});
