import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

/**
 * GET /api/reports/catalog
 * Returns the full Hathway report catalog (44 reports we mapped).
 * Boss-only.
 */
export const GET = withApi(async () => {
  await requireApiAuth(["boss"]);
  const supabase = createClient();
  const { data, error } = await supabase
    .from("hathway_reports_catalog")
    .select("id, name, url_path, category, description, scrape_priority")
    .order("scrape_priority", { ascending: true })
    .order("name", { ascending: true });

  if (error) {
    console.error("[catalog]", error);
    throw new ApiError(500, "Could not load catalog");
  }

  // Group by category for easier UI rendering
  const byCategory: Record<string, typeof data> = {};
  for (const r of data ?? []) {
    const cat = r.category || "other";
    if (!byCategory[cat]) byCategory[cat] = [];
    byCategory[cat]!.push(r);
  }

  return ok({ reports: data ?? [], by_category: byCategory });
});
