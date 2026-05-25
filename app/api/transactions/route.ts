import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, parseQuery, requireApiAuth, withApi } from "@/lib/api";
import { TransactionsQuerySchema } from "@/lib/validation";

/**
 * GET /api/transactions
 *
 * Unified timeline of payments + automation jobs from `transactions_view`.
 * Returns rows ordered by `happened_at` desc.
 */
export const GET = withApi(async (req: NextRequest) => {
  await requireApiAuth(["boss", "callcenter"]);
  const q = parseQuery(req, TransactionsQuerySchema);
  const supabase = createClient();

  let query = supabase
    .from("transactions_view")
    .select(
      "id, kind, customer_id, network_id, amount, detail_type, reference, status, happened_at, actor_id, related_job_id, notes"
    )
    .order("happened_at", { ascending: false })
    .limit(q.limit);

  if (q.network_id) query = query.eq("network_id", q.network_id);
  if (q.customer_id) query = query.eq("customer_id", q.customer_id);
  if (q.kind) query = query.eq("kind", q.kind);
  if (q.from) query = query.gte("happened_at", q.from);
  if (q.to) query = query.lte("happened_at", q.to);

  const { data, error } = await query;
  if (error) {
    console.error("[transactions]", error);
    throw new ApiError(500, "Could not load transactions");
  }

  // Hydrate with customer + network names so the UI can render them
  const customerIds = Array.from(
    new Set((data ?? []).map((r) => r.customer_id).filter(Boolean))
  ) as string[];
  const networkIds = Array.from(
    new Set((data ?? []).map((r) => r.network_id).filter(Boolean))
  ) as string[];

  const [customersResp, networksResp] = await Promise.all([
    customerIds.length
      ? supabase.from("customers").select("id, full_name, stb_number").in("id", customerIds)
      : Promise.resolve({ data: [] as Array<{id:string;full_name:string;stb_number:string}> }),
    networkIds.length
      ? supabase.from("networks").select("id, name").in("id", networkIds)
      : Promise.resolve({ data: [] as Array<{id:string;name:string}> })
  ]);

  const cMap = new Map((customersResp.data ?? []).map((c) => [c.id, c]));
  const nMap = new Map((networksResp.data ?? []).map((n) => [n.id, n]));

  return ok({
    transactions: (data ?? []).map((r) => ({
      ...r,
      customer_name: r.customer_id ? cMap.get(r.customer_id)?.full_name ?? null : null,
      stb_number: r.customer_id ? cMap.get(r.customer_id)?.stb_number ?? null : null,
      network_name: r.network_id ? nMap.get(r.network_id)?.name ?? null : null
    }))
  });
});
