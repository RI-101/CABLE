import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";
import Link from "next/link";
import { formatCurrency } from "@/lib/utils";
import { TamperDismissButton } from "./TamperDismissButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pack Manager — ARKS" };

export default async function PackManagerHomePage() {
  const user = await requireRole(["pack_manager", "boss"]);
  const supabase = createClient();

  // Tamper alerts pending review for this network
  const tamperQuery = supabase
    .from("tamper_log")
    .select(`id, customer_id, network_id, detected_at, hathway_status,
             arks_last_activation_at, days_without_activation, notes,
             customers(full_name, phone, stb_number, current_plan)`)
    .eq("status", "suspected")
    .order("detected_at", { ascending: false })
    .limit(50);
  if (user.role === "pack_manager" && user.network_id) {
    tamperQuery.eq("network_id", user.network_id);
  }
  const { data: tampers } = await tamperQuery;

  const { data: tickets } = await supabase
    .from("tickets")
    .select(
      `id, ticket_type, status, priority, customer_id, network_id,
       payment_amount, payment_method, expected_pack_price, amount_mismatch_diff,
       description, created_at, parent_ticket_id,
       customers(full_name, phone, stb_number, current_plan),
       networks(name)`
    )
    .eq("ticket_type", "special")
    .in("status", ["open", "assigned", "in_progress"])
    .order("created_at", { ascending: false })
    .limit(100);

  const openCount = (tickets ?? []).filter((t) => t.status === "open").length;
  const inProgressCount = (tickets ?? []).filter((t) => t.status === "in_progress").length;

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-6xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Pack Manager</h1>
        <p className="text-sm text-text-muted mt-1">
          Special tickets raised because of payment amount mismatches.
          Verify with the customer, then resolve with the correct plan.
        </p>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Open" value={openCount.toString()} tone={openCount > 0 ? "warning" : "default"} />
        <Kpi label="In progress" value={inProgressCount.toString()} />
        <Kpi label="Total pending" value={(tickets?.length ?? 0).toString()} />
        <Kpi label="Tamper alerts" value={(tampers?.length ?? 0).toString()} tone={(tampers?.length ?? 0) > 0 ? "danger" : "default"} />
      </div>

      {/* Tamper alerts — renewals that happened outside ARKS */}
      {(tampers?.length ?? 0) > 0 ? (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium">Tamper alerts — renewals done outside ARKS</h2>
              <span className="text-xs text-text-muted">Only you and boss can see these</span>
            </div>
          </CardHeader>
          <CardBody className="p-0">
            <ul className="divide-y divide-border">
              {(tampers ?? []).map((t) => {
                const cust = (t as { customers?: { full_name?: string; phone?: string; stb_number?: string; current_plan?: string } }).customers;
                return (
                  <li key={t.id} className="px-5 py-3 flex items-start justify-between gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-medium">{cust?.full_name}</div>
                      <div className="text-xs text-text-muted font-mono">
                        STB {cust?.stb_number} · Plan {cust?.current_plan ?? "—"}
                      </div>
                      <div className="text-xs text-text-muted">
                        Hathway shows: <span className="text-warning">{t.hathway_status}</span>
                        {t.arks_last_activation_at ? (
                          <> · Last ARKS activation: {new Date(t.arks_last_activation_at).toLocaleDateString("en-IN")}</>
                        ) : " · No ARKS activation on record"}
                      </div>
                      {t.days_without_activation != null ? (
                        <div className="text-xs text-danger">
                          {t.days_without_activation} days active on Hathway without ARKS record
                        </div>
                      ) : null}
                    </div>
                    <div className="shrink-0">
                      <TamperDismissButton tamperLogId={t.id} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Tickets to review</h2>
        </CardHeader>
        <CardBody className="p-0">
          {!tickets || tickets.length === 0 ? (
            <div className="px-5 py-10 text-center text-text-muted text-sm">
              Inbox empty — no amount mismatches pending review.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {tickets.map((t) => {
                const cust = (t as { customers?: { full_name?: string; phone?: string; stb_number?: string; current_plan?: string } }).customers;
                const net = (t as { networks?: { name?: string } }).networks;
                const diff = t.amount_mismatch_diff != null ? Number(t.amount_mismatch_diff) : null;
                return (
                  <li key={t.id}>
                    <Link
                      href={`/packmanager/tickets/${t.id}`}
                      className="block px-5 py-3 hover:bg-surface-2 transition"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="min-w-0">
                          <div className="font-medium">{cust?.full_name}</div>
                          <div className="text-xs text-text-muted font-mono mt-0.5">
                            STB {cust?.stb_number} · {net?.name}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="text-xs font-mono">
                            Paid {formatCurrency(t.payment_amount)} vs expected {formatCurrency(t.expected_pack_price)}
                            {diff != null ? (
                              <span className={diff > 0 ? "text-warning ml-2" : "text-danger ml-2"}>
                                {diff > 0 ? "+" : ""}₹{diff}
                              </span>
                            ) : null}
                          </div>
                          <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                          <Badge tone={t.priority === "urgent" ? "danger" : t.priority === "high" ? "warning" : "default"}>
                            {t.priority}
                          </Badge>
                        </div>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function Kpi({
  label,
  value,
  tone = "default"
}: {
  label: string;
  value: string;
  tone?: "warning" | "danger" | "default";
}) {
  const accent =
    tone === "warning" ? "text-warning" : tone === "danger" ? "text-danger" : "text-text";
  return (
    <div className="bg-surface border border-border rounded-lg p-5">
      <div className="text-[10px] uppercase tracking-[0.12em] text-text-muted font-medium">{label}</div>
      <div className={`stat-hero-sm mt-2 ${accent}`}>{value}</div>
    </div>
  );
}
