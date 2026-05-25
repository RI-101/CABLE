/**
 * One-shot import of the Mahalakshmi customer Excel into public.customers.
 * Source: data/mahalakshmi_customers.xls
 *
 * Run: npm run import:mahalakshmi
 *
 * Keyed on (network_id, stb_number). Existing rows are UPDATED.
 * New rows are INSERTED.
 */

import { config } from "dotenv";
import * as XLSX from "xlsx";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

const FILE = "data/mahalakshmi_customers.xls";
const NETWORK_HATHWAY_ACCOUNT_ID = "1339024711"; // Sri Mahalakshmi

type Row = Record<string, unknown>;

function pickStr(r: Row, key: string): string {
  const v = r[key];
  if (v == null) return "";
  return String(v).trim();
}

function pickNum(r: Row, key: string): number | null {
  const v = r[key];
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^\d.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function pickInt(r: Row, key: string): number | null {
  const v = pickNum(r, key);
  return v != null ? Math.round(v) : null;
}

function parseDate(v: unknown): string | null {
  if (!v) return null;
  const s = String(v).trim();
  if (!s || s.startsWith("0000-00-00") || s === "null") return null;
  // YYYY-MM-DD HH:MM:SS
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  // DD/MM/YYYY or DD-MM-YYYY
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return null;
}

function normaliseStatus(v: unknown): string {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return "active";
  if (["active", "activated", "a", "1"].includes(s)) return "active";
  if (["inactive", "deactivated", "i", "0"].includes(s)) return "inactive";
  if (["suspended", "hold", "h"].includes(s)) return "suspended";
  if (["expired", "exp", "e"].includes(s)) return "expired";
  if (["cancelled", "canceled", "terminated", "c"].includes(s)) return "cancelled";
  return "active";
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("Missing SUPABASE env vars");
    process.exit(1);
  }
  const supabase = createClient(url, key);

  // Resolve network
  const { data: network, error: netErr } = await supabase
    .from("networks")
    .select("id, name")
    .eq("hathway_account_id", NETWORK_HATHWAY_ACCOUNT_ID)
    .maybeSingle();
  if (netErr || !network) {
    console.error("Could not find network:", netErr);
    process.exit(1);
  }
  console.log(`→ Importing into "${network.name}" (id ${network.id.slice(0, 8)})`);

  const wb = XLSX.readFile(FILE);
  const ws = wb.Sheets[wb.SheetNames[0]!]!;
  const rows = XLSX.utils.sheet_to_json<Row>(ws, { defval: "" });
  console.log(`→ Parsed ${rows.length} rows from ${FILE}`);

  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const errors: Array<{ row: number; reason: string }> = [];

  // Process in batches to avoid hammering the DB
  const BATCH = 50;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    await Promise.all(
      batch.map(async (raw, j) => {
        const rowIdx = i + j;
        const stb = pickStr(raw, "STB");
        if (!stb) {
          skipped++;
          errors.push({ row: rowIdx, reason: "missing STB" });
          return;
        }

        const customer = {
          network_id: network.id,
          serial_number: pickInt(raw, "Sl") ?? undefined,
          hathway_customer_id: pickStr(raw, "CUST_ID") || null,
          full_name: pickStr(raw, "NAME") || "Unnamed",
          status: normaliseStatus(raw["STATUS"]),
          phone: pickStr(raw, "PHONE") || "0000000000",
          stb_number: stb,
          vc_number: pickStr(raw, "VC") || null,
          address: pickStr(raw, "ADDRESS") || "—",
          area: pickStr(raw, "AREA") || null,
          monthly_amount: pickNum(raw, "PACK AMOUNT"),
          last_recharge_amount: pickNum(raw, "LAST PAID AMOUNT"),
          last_recharge_date: parseDate(raw["LAST PAID DATE"]),
          hathway_ref_data: {
            sl: pickInt(raw, "Sl"),
            cust_id: pickStr(raw, "CUST_ID"),
            stb_serial_nuid: pickStr(raw, "STB SERIAL/NUID"),
            stb_model: pickStr(raw, "STBMODAL"),
            due_amount: pickNum(raw, "DUE")
          },
          last_synced_at: new Date().toISOString()
        };

        try {
          const { data: existing } = await supabase
            .from("customers")
            .select("id")
            .eq("network_id", network.id)
            .eq("stb_number", stb)
            .maybeSingle();

          if (existing) {
            const { error } = await supabase
              .from("customers")
              .update(customer)
              .eq("id", existing.id);
            if (error) {
              errors.push({ row: rowIdx, reason: error.message });
              skipped++;
            } else {
              updated++;
            }
          } else {
            const { error } = await supabase.from("customers").insert(customer);
            if (error) {
              errors.push({ row: rowIdx, reason: error.message });
              skipped++;
            } else {
              inserted++;
            }
          }
        } catch (e) {
          errors.push({ row: rowIdx, reason: (e as Error).message });
          skipped++;
        }
      })
    );
    process.stdout.write(
      `\r  processed ${Math.min(i + BATCH, rows.length)}/${rows.length} · ${inserted} new · ${updated} updated · ${skipped} skipped`
    );
  }
  console.log();
  console.log();
  console.log("=".repeat(60));
  console.log(`Inserted: ${inserted}`);
  console.log(`Updated:  ${updated}`);
  console.log(`Skipped:  ${skipped}`);
  if (errors.length > 0) {
    console.log(`Errors (${errors.length} total, first 10):`);
    errors.slice(0, 10).forEach((e) => console.log(`  row ${e.row}: ${e.reason}`));
  }

  // Final stats
  const { count: total } = await supabase
    .from("customers")
    .select("*", { count: "exact", head: true })
    .eq("network_id", network.id);
  const { count: active } = await supabase
    .from("customers")
    .select("*", { count: "exact", head: true })
    .eq("network_id", network.id)
    .eq("status", "active");
  console.log();
  console.log(`Mahalakshmi total now: ${total} customers · ${active} active`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
