import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "All Tickets — ARKS" };

export default async function PackManagerTicketsPage() {
  const user = await requireRole(["pack_manager", "boss"]);
  const supabase = createClient();

  let q = supabase
    .from("tickets")
    .select(
      `id, ticket_type, status, priority, created_at,
       payment_amount, expected_pack_price, amount_mismatch_diff, payment_method,
       customers(full_name, stb_number, phone),
       networks(name),
       raiser:raised_by(full_name)`
    )
    .order("created_at", { ascending: false })
    .limit(300);

  if (user.role === "pack_manager" && user.network_id) {
    q = q.eq("network_id", user.network_id);
  }

  const { data: tickets } = await q;
  const rows = tickets ?? [];

  const open     = rows.filter((t) => ["open", "assigned", "in_progress"].includes(t.status)).length;
  const resolved = rows.filter((t) => t.status === "resolved").length;

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-6xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">All Tickets</h1>
        <p className="text-sm text-text-muted mt-1">
          Every ticket in your network — all types, all employees.
        </p>
      </header>

      <div className="grid grid-cols-3 gap-4">
        <Kpi label="Open"     value={open}        tone={open > 0 ? "warning" : "default"} />
        <Kpi label="Resolved" value={resolved}     tone="success" />
        <Kpi label="Total"    value={rows.length}  />
      </div>

      <Card>
        <CardBody className="p-0 overflow-x-auto">
          <table className="w-full text-sm min-w-[700px]">
            <thead className="text-[10px] uppercase tracking-[0.1em] text-text-muted bg-surface-2">
              <tr>
                <th className="text-left px-5 py-3 font-medium">When</th>
                <th className="text-left px-5 py-3 font-medium">Customer</th>
                <th className="text-left px-5 py-3 font-medium">Type</th>
                <th className="text-left px-5 py-3 font-medium">Paid</th>
                <th className="text-left px-5 py-3 font-medium">Expected</th>
                <th className="text-left px-5 py-3 font-medium">Gap</th>
                <th className="text-left px-5 py-3 font-medium">Via</th>
                <th className="text-left px-5 py-3 font-medium">Raised by</th>
                <th className="text-left px-5 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-16 text-center text-text-muted">
                    No special tickets — all amounts are matching.
                  </td>
                </tr>
              ) : rows.map((t) => {
                const cust   = (t as { customers?: { full_name?: string; stb_number?: string; phone?: string } }).customers;
                const net    = (t as { networks?: { name?: string } }).networks;
                const raiser = (t as { raiser?: { full_name?: string } }).raiser;
                const diff   = Number(t.amount_mismatch_diff ?? 0);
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
                    <td className="px-5 py-3 text-xs capitalize">{t.ticket_type?.replace("_", " ") ?? "—"}</td>
                    <td className="px-5 py-3 font-mono">{formatCurrency(t.payment_amount)}</td>
                    <td className="px-5 py-3 font-mono text-text-muted">{formatCurrency(t.expected_pack_price)}</td>
                    <td className="px-5 py-3 font-mono">
                      <span className={diff < 0 ? "text-danger" : "text-warning"}>
                        {diff > 0 ? "+" : ""}₹{diff}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs capitalize">{t.payment_method ?? "—"}</td>
                    <td className="px-5 py-3 text-xs">{raiser?.full_name ?? "—"}</td>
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

function Kpi({ label, value, tone = "default" }: { label: string; value: number; tone?: "warning" | "success" | "default" }) {
  const color = tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-text";
  return (
    <div className="bg-surface border border-border rounded-lg p-5">
      <div className="text-[10px] uppercase tracking-[0.12em] text-text-muted font-medium">{label}</div>
      <div className={`stat-hero-sm mt-2 ${color}`}>{value.toLocaleString("en-IN")}</div>
    </div>
  );
}
