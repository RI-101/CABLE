import type { NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

/**
 * POST /api/customers/import/preview
 * Body: multipart/form-data with `file` and `network_id`
 *
 * Parses the uploaded Excel, returns:
 *   { headers, rows (first 10), suggested_mapping, total_rows }
 *
 * The intelligent column mapping handles common Hathway export variations.
 */
export const POST = withApi(async (req: NextRequest) => {
  await requireApiAuth(["boss"]);
  const form = await req.formData();
  const file = form.get("file");
  const networkId = form.get("network_id") as string | null;
  if (!file || !(file instanceof File)) throw new ApiError(400, "file required");
  if (!networkId) throw new ApiError(400, "network_id required");

  const buf = Buffer.from(await file.arrayBuffer());
  let wb;
  try {
    wb = XLSX.read(buf, { type: "buffer" });
  } catch (e) {
    throw new ApiError(400, `Could not parse Excel: ${(e as Error).message}`);
  }
  if (!wb.SheetNames.length) throw new ApiError(400, "No sheets in workbook");
  const sheet = wb.Sheets[wb.SheetNames[0]!]!;
  const json: Array<Record<string, unknown>> = XLSX.utils.sheet_to_json(sheet, { defval: "" });
  if (json.length === 0) {
    return ok({ headers: [], rows: [], total_rows: 0, suggested_mapping: {} });
  }
  const headers = Object.keys(json[0]!);
  const preview = json.slice(0, 10);

  const suggested = suggestColumnMapping(headers);
  return ok({
    headers,
    rows: preview,
    total_rows: json.length,
    suggested_mapping: suggested
  });
});

/**
 * Heuristic column → customer-field mapping. Returns an object mapping
 * destination field → source column header (or null if not found).
 */
function suggestColumnMapping(headers: string[]): Record<string, string | null> {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const idx: Record<string, string> = {};
  for (const h of headers) idx[norm(h)] = h;

  const find = (...candidates: string[]) => {
    for (const c of candidates) {
      const k = norm(c);
      if (idx[k]) return idx[k];
    }
    // Substring match as fallback
    for (const c of candidates) {
      const k = norm(c);
      for (const [hkey, hval] of Object.entries(idx)) {
        if (hkey.includes(k)) return hval;
      }
    }
    return null;
  };

  return {
    full_name: find("customer name", "name", "subscriber name", "customer", "full name"),
    phone: find("mobile number", "mobile", "phone", "rmn", "contact", "phone number"),
    whatsapp: find("whatsapp", "wa", "whats app"),
    address: find("customer address", "address", "installation address"),
    area: find("area", "locality", "city", "town"),
    stb_number: find("stb number", "stb no", "stb#", "stb", "settop box", "set top box"),
    vc_number: find("vc number", "vc id", "vc no", "vc", "viewing card", "vc/mac id", "vcid"),
    account_no: find("account no", "account number", "customer account no", "customer a/c no", "acno"),
    boc_number: find("boc", "boc number", "box code", "box id"),
    current_plan: find("pack name", "package", "current plan", "plan name", "scheme", "scheme name"),
    plan_expiry: find("plan end date", "end date", "expiry date", "valid upto", "plan expiry", "pack end"),
    service_started_at: find("service date", "start date", "service start", "pack start", "pack start date"),
    installation_date: find("installation date", "install date", "installation"),
    monthly_amount: find("pack price", "monthly amount", "amount", "mrp", "price", "monthly"),
    status: find("status", "active status", "subscription status")
  };
}
