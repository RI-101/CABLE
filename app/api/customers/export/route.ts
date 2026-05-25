import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ApiError, parseQuery, requireApiAuth, withApi } from "@/lib/api";
import { CustomersExportQuerySchema } from "@/lib/validation";

/**
 * GET /api/customers/export?network_id=&status=
 *
 * Returns CSV download of customers + their Main TV subscriber_boxes data.
 * Boss-only.
 */
export const GET = withApi(async (req: NextRequest) => {
  await requireApiAuth(["boss"]);
  const q = parseQuery(req, CustomersExportQuerySchema);
  const supabase = createClient();

  let query = supabase
    .from("customers")
    .select(
      `id, full_name, phone, whatsapp, address, area,
       account_no, boc_number, stb_number, vc_number,
       current_plan, plan_expiry, service_started_at,
       status, monthly_amount, last_recharge_date, last_recharge_amount,
       secondary_tv_count, notes, created_at, networks(name)`
    )
    .order("created_at", { ascending: false });

  if (q.network_id) query = query.eq("network_id", q.network_id);
  if (q.status) query = query.eq("status", q.status);

  const { data, error } = await query;
  if (error) {
    console.error("[customers/export]", error);
    throw new ApiError(500, "Could not export customers");
  }

  const headers = [
    "Customer Name",
    "Network",
    "Phone",
    "WhatsApp",
    "Address",
    "Area",
    "Account No",
    "BOC Number",
    "STB Number",
    "VC Number",
    "Current Plan",
    "Service Start",
    "Plan End",
    "Status",
    "Monthly Amount",
    "Last Recharge",
    "Last Amount",
    "Secondary TVs",
    "Notes",
    "Created"
  ];

  const escape = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    const s = String(v).replace(/"/g, '""');
    return /[",\n]/.test(s) ? `"${s}"` : s;
  };

  const rows = (data ?? []).map((c) => {
    const networkName = (c as { networks?: { name?: string } }).networks?.name ?? "";
    return [
      c.full_name,
      networkName,
      c.phone,
      c.whatsapp,
      c.address,
      c.area,
      c.account_no,
      c.boc_number,
      c.stb_number,
      c.vc_number,
      c.current_plan,
      c.service_started_at,
      c.plan_expiry,
      c.status,
      c.monthly_amount,
      c.last_recharge_date,
      c.last_recharge_amount,
      c.secondary_tv_count,
      c.notes,
      new Date(c.created_at).toISOString().slice(0, 10)
    ].map(escape).join(",");
  });

  const csv = [headers.map(escape).join(","), ...rows].join("\n");
  const filename = `arks-customers-${new Date().toISOString().slice(0, 10)}.csv`;

  return new Response(csv, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-cache"
    }
  });
});
