import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";
import { TicketTimeline } from "@/components/TicketTimeline";
import { TaskActions } from "./TaskActions";

export const dynamic = "force-dynamic";

export default async function OnFieldTaskPage({ params }: { params: { id: string } }) {
  const user = await requireRole(["field", "boss"]);
  const supabase = createClient();

  const { data: t } = await supabase
    .from("tickets")
    .select(
      `*,
       customers(id, full_name, phone, address, area, stb_number, current_plan)`
    )
    .eq("id", params.id)
    .maybeSingle();
  if (!t) notFound();

  const cust = (t as { customers?: { id?: string; full_name?: string; phone?: string; address?: string; area?: string; stb_number?: string } }).customers;
  const mapHref = cust?.address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        cust.address + (cust.area ? `, ${cust.area}` : "")
      )}`
    : null;

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-2xl mx-auto">
      <div className="text-xs text-text-muted">
        <Link href="/onfield" className="hover:text-text">
          ← back to my tasks
        </Link>
      </div>

      <header className="space-y-2">
        <Badge tone={statusTone(t.status)}>{t.status}</Badge>
        <h1 className="text-xl font-semibold tracking-tight">
          {cust?.full_name}
        </h1>
        <div className="text-sm text-text-muted capitalize">
          {t.complaint_type?.replace(/_/g, " ") ?? t.ticket_type}
        </div>
      </header>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Customer</h2>
        </CardHeader>
        <CardBody className="space-y-3 text-sm">
          <div>
            <div className="text-xs text-text-muted">Phone</div>
            <a href={`tel:${cust?.phone}`} className="text-accent hover:underline font-mono">
              {cust?.phone}
            </a>
          </div>
          <div>
            <div className="text-xs text-text-muted">STB</div>
            <div className="font-mono">{cust?.stb_number}</div>
          </div>
          <div>
            <div className="text-xs text-text-muted">Address</div>
            <div className="whitespace-pre-wrap">{cust?.address}</div>
            {cust?.area ? <div className="text-text-muted">{cust.area}</div> : null}
            {mapHref ? (
              <a
                href={mapHref}
                target="_blank"
                rel="noreferrer"
                className="inline-block mt-2 text-xs text-accent hover:underline"
              >
                Open in Google Maps →
              </a>
            ) : null}
          </div>
          {t.description ? (
            <div>
              <div className="text-xs text-text-muted">Description</div>
              <div className="whitespace-pre-wrap mt-1">{t.description}</div>
            </div>
          ) : null}
          {t.screenshot_url ? (
            <div>
              <div className="text-xs text-text-muted">Customer screenshot</div>
              <a
                href={t.screenshot_url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-accent hover:underline"
              >
                {t.screenshot_url}
              </a>
            </div>
          ) : null}
        </CardBody>
      </Card>

      <TaskActions ticketId={t.id} currentStatus={t.status} ticketType={t.ticket_type} />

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
