import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tickets — ARKS" };

const TICKET_TYPE_LABELS: Record<string, string> = {
  complaint: "Complaint",
  activation: "Activation",
  special: "Special (amount mismatch)"
};

export default async function BossTicketsPage({
  searchParams
}: {
  searchParams: { type?: string; status?: string; network_id?: string };
}) {
  await requireRole(["boss"]);
  const supabase = createClient();

  let q = supabase
    .from("tickets")
    .select(
      `id, ticket_type, status, priority, created_at, customer_id, network_id,
       complaint_type, payment_amount, expected_pack_price, amount_mismatch_diff,
       resolved_at,
       customers(full_name, stb_number),
       networks(name),
       raiser:raised_by(full_name, role),
       assignee:assigned_to(full_name, role)`
    )
    .order("created_at", { ascending: false })
    .limit(300);
  if (searchParams.type) q = q.eq("ticket_type", searchParams.type);
  if (searchParams.status) q = q.eq("status", searchParams.status);
  if (searchParams.network_id) q = q.eq("network_id", searchParams.network_id);

  const { data: tickets } = await q;
  const { data: networks } = await supabase.from("networks").select("id, name").order("name");

  // KPIs
  const open = (tickets ?? []).filter((t) => ["open", "assigned", "in_progress"].includes(t.status)).length;
  const escalated = (tickets ?? []).filter((t) => t.status === "escalated").length;
  const resolved = (tickets ?? []).filter((t) => t.status === "resolved").length;

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-7xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Tickets</h1>
        <p className="text-sm text-text-muted mt-1">
          Every ticket across all networks · complaints, activations &amp; special cases.
        </p>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Open / active" value={open} />
        <Kpi label="Escalated" value={escalated} tone={escalated > 0 ? "warning" : "default"} />
        <Kpi label="Resolved" value={resolved} tone="success" />
        <Kpi label="Total" value={tickets?.length ?? 0} />
      </div>

      <div className="flex gap-2 flex-wrap">
        <FilterChip label="All" href="/boss/tickets" active={!searchParams.type && !searchParams.status} />
        <FilterChip label="Complaints" href="/boss/tickets?type=complaint" active={searchParams.type === "complaint"} />
        <FilterChip label="Activations" href="/boss/tickets?type=activation" active={searchParams.type === "activation"} />
        <FilterChip label="Special" href="/boss/tickets?type=special" active={searchParams.type === "special"} />
        <FilterChip label="Open" href="/boss/tickets?status=open" active={searchParams.status === "open"} />
        <FilterChip label="Escalated" href="/boss/tickets?status=escalated" active={searchParams.status === "escalated"} />
        <FilterChip label="Resolved" href="/boss/tickets?status=resolved" active={searchParams.status === "resolved"} />
      </div>

      <Card>
        <CardBody className="p-0 overflow-x-auto">
          <table className="w-full text-sm min-w-[1100px]">
            <thead className="text-xs uppercase tracking-wider text-text-muted bg-surface-2">
              <tr>
                <th className="text-left px-5 py-3 font-medium">When</th>
                <th className="text-left px-5 py-3 font-medium">Type</th>
                <th className="text-left px-5 py-3 font-medium">Customer</th>
                <th className="text-left px-5 py-3 font-medium">Network</th>
                <th className="text-left px-5 py-3 font-medium">Detail</th>
                <th className="text-left px-5 py-3 font-medium">Raiser</th>
                <th className="text-left px-5 py-3 font-medium">Assignee</th>
                <th className="text-left px-5 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(tickets ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-text-muted">
                    No tickets match.
                  </td>
                </tr>
              ) : (
                tickets!.map((t) => {
                  const cust = (t as { customers?: { full_name?: string; stb_number?: string } }).customers;
                  const net = (t as { networks?: { name?: string } }).networks;
                  const raiser = (t as { raiser?: { full_name?: string; role?: string } }).raiser;
                  const assignee = (t as { assignee?: { full_name?: string; role?: string } }).assignee;
                  const detail =
                    t.ticket_type === "complaint"
                      ? t.complaint_type?.replace(/_/g, " ")
                      : t.ticket_type === "activation"
                        ? `paid ${formatCurrency(t.payment_amount)}`
                        : t.ticket_type === "special"
                          ? `mismatch ${t.amount_mismatch_diff != null ? "₹" + t.amount_mismatch_diff : ""}`
                          : "—";
                  return (
                    <tr key={t.id} className="hover:bg-surface-2 transition">
                      <td className="px-5 py-2.5 text-xs text-text-muted whitespace-nowrap">
                        {new Date(t.created_at).toLocaleString("en-IN", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit"
                        })}
                      </td>
                      <td className="px-5 py-2.5">
                        <Badge
                          tone={
                            t.ticket_type === "special"
                              ? "danger"
                              : t.ticket_type === "activation"
                                ? "accent"
                                : t.ticket_type === "complaint"
                                  ? "warning"
                                  : "default"
                          }
                        >
                          {TICKET_TYPE_LABELS[t.ticket_type] ?? t.ticket_type}
                        </Badge>
                      </td>
                      <td className="px-5 py-2.5">
                        <Link
                          href={`/customer/${t.customer_id}`}
                          className="hover:text-accent"
                        >
                          {cust?.full_name ?? "—"}
                        </Link>
                        <div className="text-xs text-text-muted font-mono">{cust?.stb_number}</div>
                      </td>
                      <td className="px-5 py-2.5 text-xs">{net?.name}</td>
                      <td className="px-5 py-2.5 text-xs capitalize">{detail}</td>
                      <td className="px-5 py-2.5 text-xs">
                        {raiser?.full_name}
                        <div className="text-text-muted">{raiser?.role}</div>
                      </td>
                      <td className="px-5 py-2.5 text-xs">
                        {assignee?.full_name ?? "—"}
                        {assignee?.role ? <div className="text-text-muted">{assignee.role}</div> : null}
                      </td>
                      <td className="px-5 py-2.5">
                        <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </CardBody>
      </Card>
    </div>
  );
}

function FilterChip({ label, href, active }: { label: string; href: string; active: boolean }) {
  return (
    <Link
      href={href}
      className={`px-3 py-1.5 rounded-full text-xs transition ${
        active
          ? "bg-accent text-white"
          : "bg-surface border border-border text-text-muted hover:text-text"
      }`}
    >
      {label}
    </Link>
  );
}

function Kpi({
  label,
  value,
  tone = "default"
}: {
  label: string;
  value: number;
  tone?: "warning" | "success" | "default";
}) {
  const accent =
    tone === "warning" ? "text-warning" : tone === "success" ? "text-success" : "text-text";
  return (
    <div className="bg-surface border border-border rounded-lg p-5">
      <div className="text-xs uppercase tracking-wider text-text-muted">{label}</div>
      <div className={`mt-2 text-2xl font-semibold font-mono ${accent}`}>
        {value.toLocaleString("en-IN")}
      </div>
    </div>
  );
}
