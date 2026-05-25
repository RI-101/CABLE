import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TicketsClient } from "@/app/(dashboard)/callcenter/tickets/TicketsClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "All Tickets — ARKS" };

export default async function OnFieldTicketsPage() {
  const user = await requireRole(["field", "boss"]);
  const supabase = createClient();

  const { data: network } = user.network_id
    ? await supabase.from("networks").select("id, name").eq("id", user.network_id).maybeSingle()
    : { data: null };

  // All tickets in this network — visibility across all employees
  let q = supabase
    .from("tickets")
    .select(
      `id, ticket_type, status, priority, customer_id, network_id,
       complaint_type, description, payment_amount, payment_method,
       expected_pack_price, amount_mismatch_diff, resolution_notes,
       pack_id, override_reason, automation_job_id,
       created_at, updated_at, resolved_at,
       customers(full_name, phone, stb_number),
       networks(name)`
    )
    .order("created_at", { ascending: false })
    .limit(300);

  if (user.role !== "boss" && user.network_id) {
    q = q.eq("network_id", user.network_id);
  }

  const { data: tickets } = await q;

  // Fetch plans for activation / pack change forms
  const { data: plans } = await supabase
    .from("plans")
    .select("id, name, monthly_price, mrp_price, payterm_days, category, network_id")
    .eq("is_active", true)
    .eq("is_offering", true)
    .order("mrp_price", { ascending: true, nullsFirst: false });

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-6xl">
      <header>
        <div className="text-xs uppercase tracking-wider text-text-muted">
          {network?.name ?? "All networks"}
        </div>
        <h1 className="text-3xl font-bold tracking-tight mt-1">All Tickets</h1>
        <p className="text-sm text-text-muted mt-1">
          Every ticket in your network — all types, all employees.
        </p>
      </header>

      <TicketsClient
        tickets={(tickets ?? []) as unknown as Parameters<typeof TicketsClient>[0]["tickets"]}
        plans={(plans ?? []) as Parameters<typeof TicketsClient>[0]["plans"]}
        networkId={user.network_id}
        currentUserId={user.id}
      />
    </div>
  );
}
