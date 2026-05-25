import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { MyTicketsGamification } from "@/components/MyTicketsGamification";
import { Card, CardBody } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "My Tickets — ARKS" };

export default async function PMMyTicketsPage() {
  const user = await requireRole(["pack_manager", "boss"]);
  const supabase = createClient();

  const { data: network } = user.network_id
    ? await supabase.from("networks").select("id, name").eq("id", user.network_id).maybeSingle()
    : { data: null };

  // PM sees special tickets they raised or were assigned to
  let q = supabase
    .from("tickets")
    .select(
      `id, ticket_type, status, priority, created_at, resolved_at,
       payment_amount, expected_pack_price, amount_mismatch_diff, payment_method,
       customers(full_name, stb_number),
       networks(name)`
    )
    .eq("ticket_type", "special")
    .order("created_at", { ascending: false })
    .limit(300);

  if (user.network_id) q = q.eq("network_id", user.network_id);

  const { data: tickets } = await q;
  const rows = tickets ?? [];

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-6xl">
      <header>
        <div className="text-xs uppercase tracking-wider text-text-muted">
          {network?.name ?? "All networks"}
        </div>
        <h1 className="text-3xl font-bold tracking-tight mt-1">My Tickets</h1>
        <p className="text-sm text-text-muted mt-1">
          Special tickets in your network — your resolution streak and daily activity.
        </p>
      </header>

      <MyTicketsGamification
        tickets={rows.map((t) => ({ created_at: t.created_at, resolved_at: (t as Record<string, unknown>).resolved_at as string | null ?? null }))}
        role="pack_manager"
      />

      <Card>
        <CardBody className="p-0 overflow-x-auto">
          <table className="w-full text-sm min-w-[620px]">
            <thead className="text-[10px] uppercase tracking-[0.1em] text-text-muted bg-surface-2">
              <tr>
                <th className="text-left px-5 py-3 font-medium">When</th>
                <th className="text-left px-5 py-3 font-medium">Customer</th>
                <th className="text-left px-5 py-3 font-medium">Paid</th>
                <th className="text-left px-5 py-3 font-medium">Expected</th>
                <th className="text-left px-5 py-3 font-medium">Gap</th>
                <th className="text-left px-5 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-16 text-center text-text-muted">
                    No special tickets yet.
                  </td>
                </tr>
              ) : rows.map((t) => {
                const cust = (t as Record<string, unknown>).customers as { full_name?: string; stb_number?: string } | null;
                const net  = (t as Record<string, unknown>).networks as { name?: string } | null;
                const diff = Number(t.amount_mismatch_diff ?? 0);
                return (
                  <tr key={t.id} className="hover:bg-surface-2 transition">
                    <td className="px-5 py-3 text-xs text-text-muted whitespace-nowrap">
                      {new Date(t.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                      <div className="font-mono">{new Date(t.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</div>
                    </td>
                    <td className="px-5 py-3">
                      <Link href={`/packmanager/tickets/${t.id}`} className="font-medium hover:text-accent">
                        {cust?.full_name ?? "—"}
                      </Link>
                      <div className="text-xs text-text-muted font-mono">{cust?.stb_number} · {net?.name}</div>
                    </td>
                    <td className="px-5 py-3 font-mono">{formatCurrency(t.payment_amount)}</td>
                    <td className="px-5 py-3 font-mono text-text-muted">{formatCurrency(t.expected_pack_price)}</td>
                    <td className="px-5 py-3 font-mono">
                      <span className={diff < 0 ? "text-danger" : "text-warning"}>
                        {diff > 0 ? "+" : ""}₹{diff}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardBody>
      </Card>
    </div>
  );
}
