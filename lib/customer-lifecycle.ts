/**
 * Local customer lifecycle — when a ticket resolves, update the customer
 * record locally with the new status + start/end dates derived from the
 * pack's payterm. NO Hathway round-trip needed.
 *
 * Per spec:
 *   "When you do activation everything you can automatically set as
 *    active here and changing start and end date yourself. No need of
 *    going every time with extracting report."
 */

import { createServiceClient } from "@/lib/supabase/service";

type ActivationContext = {
  customer_id: string;
  pack_id: string | null;
  ticket_id: string;
  actor_id: string;
  start_date?: string; // optional explicit start; defaults to today
};

/**
 * Apply an activation: set customer to active, populate start_date and
 * end_date based on the pack's payterm_days. Also writes a pack_history row.
 */
export async function applyActivationLocally(ctx: ActivationContext): Promise<{
  ok: boolean;
  new_status: string;
  start_date: string;
  end_date: string | null;
  pack_name: string | null;
}> {
  const supabase = createServiceClient();

  // Resolve pack details
  let packName: string | null = null;
  let payterm = 30;
  let monthlyAmount: number | null = null;
  if (ctx.pack_id) {
    const { data: pack } = await supabase
      .from("plans")
      .select("name, payterm_days, monthly_price, activation_price, mrp_price")
      .eq("id", ctx.pack_id)
      .maybeSingle();
    if (pack) {
      packName = pack.name;
      payterm = pack.payterm_days ?? 30;
      monthlyAmount = pack.activation_price ?? pack.mrp_price ?? pack.monthly_price ?? null;
    }
  }

  const start = ctx.start_date
    ? new Date(ctx.start_date)
    : new Date();
  const end = new Date(start);
  end.setDate(end.getDate() + payterm);

  const startStr = start.toISOString().slice(0, 10);
  const endStr = end.toISOString().slice(0, 10);

  // Get current customer's network for pack_history
  const { data: cust } = await supabase
    .from("customers")
    .select("network_id, current_plan")
    .eq("id", ctx.customer_id)
    .maybeSingle();

  // Update the customer record locally
  const updates: Record<string, unknown> = {
    status: "active",
    activation_status: "active",
    service_started_at: startStr,
    plan_expiry: endStr,
    last_recharge_date: startStr
  };
  if (packName) updates.current_plan = packName;
  if (monthlyAmount != null) {
    updates.monthly_amount = monthlyAmount;
    updates.last_recharge_amount = monthlyAmount;
  }

  await supabase.from("customers").update(updates).eq("id", ctx.customer_id);

  // Write a pack_history row for the audit trail
  if (cust) {
    await supabase.from("pack_history").insert({
      customer_id: ctx.customer_id,
      network_id: cust.network_id,
      pack_id: ctx.pack_id,
      pack_name: packName,
      pack_price: monthlyAmount,
      start_date: startStr,
      end_date: endStr,
      status: "active",
      source: "activation_ticket",
      ticket_id: ctx.ticket_id
    });
  }

  return {
    ok: true,
    new_status: "active",
    start_date: startStr,
    end_date: endStr,
    pack_name: packName
  };
}
