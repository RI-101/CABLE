import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";
import { TicketTimeline } from "@/components/TicketTimeline";
import { TicketResolveForm } from "./TicketResolveForm";
import { formatCurrency, formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function PackManagerTicketDetailPage({
  params
}: {
  params: { id: string };
}) {
  await requireRole(["pack_manager", "boss"]);
  const supabase = createClient();

  const { data: t } = await supabase
    .from("tickets")
    .select(
      `*,
       customers(id, full_name, phone, address, area, stb_number, current_plan, monthly_amount, plan_expiry),
       networks(name)`
    )
    .eq("id", params.id)
    .maybeSingle();

  if (!t) notFound();

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-5xl">
      <div className="text-xs text-text-muted">
        <Link href="/packmanager" className="hover:text-text">
          ← back
        </Link>
      </div>

      <header className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <div className="text-xs uppercase tracking-wider text-text-muted">
            Special ticket · {(t as { networks?: { name?: string } }).networks?.name}
          </div>
          <h1 className="text-3xl font-bold tracking-tight mt-1">
            {(t as { customers?: { full_name?: string } }).customers?.full_name}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={statusTone(t.status)}>{t.status}</Badge>
          <Badge tone={t.priority === "urgent" ? "danger" : "warning"}>{t.priority}</Badge>
        </div>
      </header>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <h2 className="text-sm font-medium">Payment vs expected</h2>
          </CardHeader>
          <CardBody className="space-y-3 text-sm">
            <KV k="Amount paid by customer" v={formatCurrency(t.payment_amount)} />
            <KV k="Expected pack price" v={formatCurrency(t.expected_pack_price)} />
            <KV
              k="Mismatch"
              v={
                t.amount_mismatch_diff != null
                  ? `${Number(t.amount_mismatch_diff) > 0 ? "+" : ""}₹${t.amount_mismatch_diff}`
                  : "—"
              }
            />
            <KV k="Payment method" v={t.payment_method ?? "—"} />
            <KV k="Reference" v={t.payment_reference ?? "—"} />
            <KV k="Filed at" v={new Date(t.created_at).toLocaleString("en-IN")} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-sm font-medium">Customer</h2>
          </CardHeader>
          <CardBody className="space-y-3 text-sm">
            <KV k="Name" v={(t as { customers?: { full_name?: string } }).customers?.full_name} />
            <KV k="Phone" v={(t as { customers?: { phone?: string } }).customers?.phone} />
            <KV k="STB" v={(t as { customers?: { stb_number?: string } }).customers?.stb_number} mono />
            <KV k="Current plan" v={(t as { customers?: { current_plan?: string } }).customers?.current_plan ?? "—"} />
            <KV
              k="Plan expires"
              v={formatDate((t as { customers?: { plan_expiry?: string | null } }).customers?.plan_expiry ?? null)}
            />
            <Link
              href={`/customer/${(t as { customers?: { id?: string } }).customers?.id}`}
              className="text-xs text-accent hover:underline"
            >
              View full profile →
            </Link>
          </CardBody>
        </Card>
      </div>

      {t.description ? (
        <Card>
          <CardHeader>
            <h2 className="text-sm font-medium">Notes from Call Centre</h2>
          </CardHeader>
          <CardBody className="text-sm whitespace-pre-wrap">{t.description}</CardBody>
        </Card>
      ) : null}

      {!["resolved", "cancelled"].includes(t.status) ? (
        <Card>
          <CardHeader>
            <h2 className="text-sm font-medium">Resolve this ticket</h2>
          </CardHeader>
          <CardBody>
            <TicketResolveForm ticketId={t.id} />
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Timeline</h2>
        </CardHeader>
        <CardBody>
          <TicketTimeline events={t.timeline} />
        </CardBody>
      </Card>
    </div>
  );
}

function KV({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-text-muted">{k}</span>
      <span className={`text-right ${mono ? "font-mono" : ""}`}>{v}</span>
    </div>
  );
}
