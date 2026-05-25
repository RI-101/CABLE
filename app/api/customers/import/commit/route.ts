import type { NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { ImportCommitSchema } from "@/lib/validation";

/**
 * POST /api/customers/import/commit
 *
 * Body: { network_id, rows: Array<Record>, column_map: Record<dest, src> }
 *
 * Upserts customers keyed on (network_id, stb_number).
 * Returns { inserted, updated, skipped, errors }.
 */
export const POST = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["boss"]);
  const body = await parseJson(req, ImportCommitSchema);
  const supabase = createServiceClient();

  // Validate network exists
  const { data: net } = await supabase
    .from("networks")
    .select("id, name")
    .eq("id", body.network_id)
    .maybeSingle();
  if (!net) throw new ApiError(404, "Network not found");

  const map = body.column_map;
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const errors: Array<{ row: number; reason: string }> = [];

  for (let i = 0; i < body.rows.length; i++) {
    const raw = body.rows[i]!;
    const stb = pick(raw, map.stb_number);
    if (!stb || String(stb).trim() === "") {
      skipped++;
      errors.push({ row: i, reason: "missing STB number" });
      continue;
    }
    const fullName = pick(raw, map.full_name) || "Unnamed";
    const phone = pick(raw, map.phone) || "0000000000";
    const address = pick(raw, map.address) || "—";

    const status = normaliseStatus(pick(raw, map.status));

    const customerRow: Record<string, unknown> = {
      network_id: body.network_id,
      full_name: String(fullName).trim(),
      phone: String(phone).trim(),
      address: String(address).trim(),
      area: pick(raw, map.area) ? String(pick(raw, map.area)).trim() : null,
      stb_number: String(stb).trim(),
      vc_number: pick(raw, map.vc_number) ? String(pick(raw, map.vc_number)).trim() : null,
      account_no: pick(raw, map.account_no) ? String(pick(raw, map.account_no)).trim() : null,
      boc_number: pick(raw, map.boc_number) ? String(pick(raw, map.boc_number)).trim() : null,
      whatsapp: pick(raw, map.whatsapp) ? String(pick(raw, map.whatsapp)).trim() : null,
      current_plan: pick(raw, map.current_plan) ? String(pick(raw, map.current_plan)).trim() : null,
      plan_expiry: parseDate(pick(raw, map.plan_expiry)),
      service_started_at: parseDate(pick(raw, map.service_started_at)),
      installation_date: parseDate(pick(raw, map.installation_date)),
      monthly_amount: parseNumber(pick(raw, map.monthly_amount)),
      status: status ?? "active"
    };

    // Check if exists
    const { data: existing } = await supabase
      .from("customers")
      .select("id")
      .eq("network_id", body.network_id)
      .eq("stb_number", customerRow.stb_number)
      .maybeSingle();

    if (existing) {
      const { error: upErr } = await supabase
        .from("customers")
        .update(customerRow)
        .eq("id", existing.id);
      if (upErr) {
        errors.push({ row: i, reason: upErr.message });
        skipped++;
      } else {
        updated++;
      }
    } else {
      const { error: insErr } = await supabase.from("customers").insert(customerRow);
      if (insErr) {
        errors.push({ row: i, reason: insErr.message });
        skipped++;
      } else {
        inserted++;
      }
    }
  }

  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: "customers.import",
    entity_type: "import",
    entity_id: null,
    network_id: body.network_id,
    metadata: { inserted, updated, skipped, total: body.rows.length },
    ip_address: info.ip,
    user_agent: info.user_agent
  });

  return ok({
    inserted,
    updated,
    skipped,
    errors: errors.slice(0, 50),
    network: net.name
  });
});

function pick(raw: Record<string, unknown>, srcCol: string | null | undefined): unknown {
  if (!srcCol) return null;
  return raw[srcCol];
}

function parseNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function parseDate(v: unknown): string | null {
  if (!v) return null;
  const s = String(v).trim();
  if (!s) return null;
  // Try common formats
  // dd/mm/yyyy or dd-mm-yyyy
  let m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) {
    const [, d, mo, y] = m;
    return `${y}-${mo!.padStart(2, "0")}-${d!.padStart(2, "0")}`;
  }
  // yyyy-mm-dd already
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const [, y, mo, d] = m;
    return `${y}-${mo!.padStart(2, "0")}-${d!.padStart(2, "0")}`;
  }
  // dd-MMM-yyyy
  m = s.match(/^(\d{1,2})[\-\s]([A-Za-z]{3})[\-\s](\d{4})$/);
  if (m) {
    const [, d, mon, y] = m;
    const months: Record<string, string> = {
      jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
      jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12"
    };
    const monthN = months[mon!.toLowerCase()];
    if (monthN) return `${y}-${monthN}-${d!.padStart(2, "0")}`;
  }
  // Excel serial date
  if (/^\d+(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 25000 && serial < 80000) {
      const ms = (serial - 25569) * 86400 * 1000;
      const d = new Date(ms);
      if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    }
  }
  return null;
}

function normaliseStatus(v: unknown): string | null {
  if (!v) return null;
  const s = String(v).trim().toLowerCase();
  if (!s) return null;
  if (["active", "activated", "a"].includes(s)) return "active";
  if (["inactive", "deactivated", "deact", "i"].includes(s)) return "inactive";
  if (["suspended", "hold", "h"].includes(s)) return "suspended";
  if (["expired", "exp", "e"].includes(s)) return "expired";
  if (["cancelled", "canceled", "terminated", "c"].includes(s)) return "cancelled";
  return null;
}
