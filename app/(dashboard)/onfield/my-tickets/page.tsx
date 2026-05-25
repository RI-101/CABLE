import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TicketsClient } from "@/app/(dashboard)/callcenter/tickets/TicketsClient";
import { MyTicketsGamification } from "@/components/MyTicketsGamification";

export const dynamic = "force-dynamic";
export const metadata = { title: "My Tickets — ARKS" };

export default async function OnFieldMyTicketsPage() {
  const user = await requireRole(["field", "boss"]);
  const supabase = createClient();

  const { data: network } = user.network_id
    ? await supabase.from("networks").select("id, name").eq("id", user.network_id).maybeSingle()
    : { data: null };

  const { data: tickets } = await supabase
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
    .eq("assigned_to", user.id)
    .order("created_at", { ascending: false })
    .limit(300);

  const { data: plans } = await supabase
    .from("plans")
    .select("id, name, monthly_price, mrp_price, payterm_days, category, network_id")
    .eq("is_active", true)
    .eq("is_offering", true)
    .order("mrp_price", { ascending: true, nullsFirst: false });

  const rows = tickets ?? [];

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-6xl">
      <header>
        <div className="text-xs uppercase tracking-wider text-text-muted">
          {network?.name ?? "All networks"}
        </div>
        <h1 className="text-3xl font-bold tracking-tight mt-1">My Tickets</h1>
        <p className="text-sm text-text-muted mt-1">
          Tickets assigned to you — your resolution streak and daily activity.
        </p>
      </header>

      <MyTicketsGamification
        tickets={rows.map((t) => ({ created_at: t.created_at, resolved_at: t.resolved_at ?? null }))}
        role="field"
      />

      <TicketsClient
        tickets={rows as unknown as Parameters<typeof TicketsClient>[0]["tickets"]}
        plans={(plans ?? []) as Parameters<typeof TicketsClient>[0]["plans"]}
        networkId={user.network_id}
        currentUserId={user.id}
      />
    </div>
  );
}
