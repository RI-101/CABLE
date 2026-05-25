import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";

export const dynamic = "force-dynamic";
export const metadata = { title: "All Tasks — ARKS" };

const PRIORITY_ORDER: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export default async function OnFieldAllTasksPage() {
  const user = await requireRole(["field", "boss"]);
  const supabase = createClient();

  const { data: tasks } = await supabase
    .from("tickets")
    .select(
      `id, ticket_type, complaint_type, priority, status, description,
       created_at, resolved_at,
       customers(full_name, phone, address, area, stb_number)`
    )
    .eq("assigned_to", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  const sorted = (tasks ?? []).slice().sort((a, b) => {
    // Open before resolved
    const aOpen = ["assigned", "in_progress"].includes(a.status) ? 0 : 1;
    const bOpen = ["assigned", "in_progress"].includes(b.status) ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    // Then priority
    return (PRIORITY_ORDER[a.priority ?? "normal"] ?? 2) - (PRIORITY_ORDER[b.priority ?? "normal"] ?? 2);
  });

  type TaskRow = typeof sorted[number];
  const active = sorted.filter((t) => ["assigned", "in_progress"].includes(t.status));
  const done   = sorted.filter((t) => t.status === "resolved");

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-2xl mx-auto">
      <header>
        <div className="text-[10px] uppercase tracking-[0.15em] text-text-muted font-medium">On Field</div>
        <h1 className="text-3xl font-bold tracking-tight mt-1">All tasks</h1>
        <p className="text-sm text-text-muted mt-1">{active.length} active · {done.length} resolved</p>
      </header>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Active ({active.length})</h2>
        </CardHeader>
        <CardBody className="p-0">
          {active.length === 0 ? (
            <div className="px-5 py-8 text-center text-text-muted text-sm">No active tasks.</div>
          ) : (
            <ul className="divide-y divide-border">
              {active.map((t) => <RowItem key={t.id} t={t as TaskRow} />)}
            </ul>
          )}
        </CardBody>
      </Card>

      {done.length > 0 && (
        <Card>
          <CardHeader>
            <h2 className="text-sm font-medium text-text-muted">Resolved ({done.length})</h2>
          </CardHeader>
          <CardBody className="p-0">
            <ul className="divide-y divide-border">
              {done.slice(0, 20).map((t) => <RowItem key={t.id} t={t as TaskRow} />)}
            </ul>
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function RowItem({ t }: { t: Record<string, unknown> }) {
  const cust = (t.customers as { full_name?: string; area?: string; stb_number?: string } | null) ?? null;
  const id         = t.id as string;
  const status     = t.status as string;
  const priority   = t.priority as string;
  const ticketType = t.ticket_type as string;
  const ctype      = t.complaint_type as string | null;
  const createdAt  = t.created_at as string;

  const minsAgo = Math.round((Date.now() - new Date(createdAt).getTime()) / 60000);
  const ago = minsAgo < 60 ? `${minsAgo}m ago` : minsAgo < 1440 ? `${Math.round(minsAgo / 60)}h ago` : `${Math.round(minsAgo / 1440)}d ago`;

  return (
    <li>
      <Link
        href={`/onfield/tasks/${id}`}
        className="block px-5 py-4 hover:bg-surface-2 active:bg-surface-2 transition"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{cust?.full_name ?? "—"}</div>
            <div className="text-xs text-text-muted capitalize mt-0.5">
              {ctype?.replace(/_/g, " ") ?? ticketType}
            </div>
            {cust?.area && <div className="text-xs text-text-muted mt-0.5">{cust.area}</div>}
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            <Badge tone={priority === "urgent" ? "danger" : priority === "high" ? "warning" : statusTone(status)}>
              {status === "resolved" ? "resolved" : priority}
            </Badge>
            <div className="text-xs text-text-muted font-mono">{ago}</div>
          </div>
        </div>
      </Link>
    </li>
  );
}
