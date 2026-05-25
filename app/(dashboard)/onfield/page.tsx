import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";
import Link from "next/link";

export const dynamic = "force-dynamic";
export const metadata = { title: "On Field — ARKS" };

export default async function OnFieldHomePage() {
  const user = await requireRole(["field", "boss"]);
  const supabase = createClient();

  const sixHoursAgo = new Date(Date.now() - 6 * 3600000).toISOString();
  const { data: clusterComplaints } = await supabase
    .from("tickets")
    .select("id, customers(area)")
    .eq("ticket_type", "complaint")
    .gte("created_at", sixHoursAgo)
    .in("status", ["open", "assigned", "in_progress"]);

  const areaCount: Record<string, number> = {};
  for (const c of clusterComplaints ?? []) {
    const area = (c as { customers?: { area?: string } }).customers?.area;
    if (area) areaCount[area] = (areaCount[area] || 0) + 1;
  }
  const clusters = Object.entries(areaCount).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]);

  const { data: tasks } = await supabase
    .from("tickets")
    .select(
      `id, ticket_type, complaint_type, priority, status, description, screenshot_url,
       created_at, customer_id,
       customers(full_name, phone, address, area, stb_number)`
    )
    .eq("assigned_to", user.id)
    .in("status", ["assigned", "in_progress"])
    .order("created_at", { ascending: false })
    .limit(50);

  const PRIORITY_ORDER: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
  const sortedTasks = (tasks ?? []).slice().sort((a, b) =>
    (PRIORITY_ORDER[a.priority ?? "normal"] ?? 2) - (PRIORITY_ORDER[b.priority ?? "normal"] ?? 2)
  );

  const open = sortedTasks.filter((t) => t.status === "assigned").length;
  const inProgress = sortedTasks.filter((t) => t.status === "in_progress").length;

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-2xl mx-auto">
      <header>
        <div className="text-xs uppercase tracking-wider text-text-muted">On Field</div>
        <h1 className="text-xl font-semibold tracking-tight mt-1">
          Hi {user.full_name.split(" ")[0]}
        </h1>
      </header>

      {clusters.length > 0 && (
        <div className="bg-warning/10 border border-warning/40 text-warning rounded-md px-4 py-3 text-sm">
          Cable issue alert — {clusters.map(([area, n]) => `${area}: ${n} complaints in 6h`).join(" · ")} — one visit may fix all.
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <Kpi label="New" value={open} tone={open > 0 ? "warning" : "default"} />
        <Kpi label="In progress" value={inProgress} />
        <Kpi label="Total" value={sortedTasks.length} />
      </div>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Your active tickets</h2>
        </CardHeader>
        <CardBody className="p-0">
          {sortedTasks.length === 0 ? (
            <div className="px-5 py-10 text-center text-text-muted text-sm">
              All clear — no tickets assigned to you right now.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {sortedTasks.map((t) => {
                const cust = (t as { customers?: { full_name?: string; phone?: string; address?: string; stb_number?: string } }).customers;
                const minsAgo = Math.round(
                  (Date.now() - new Date(t.created_at).getTime()) / 60000
                );
                const ago =
                  minsAgo < 60
                    ? `${minsAgo}m ago`
                    : minsAgo < 1440
                      ? `${Math.round(minsAgo / 60)}h ago`
                      : `${Math.round(minsAgo / 1440)}d ago`;
                return (
                  <li key={t.id}>
                    <Link
                      href={`/onfield/tasks/${t.id}`}
                      className="block px-5 py-4 hover:bg-surface-2 active:bg-surface-2 transition"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium">
                            {cust?.full_name}
                          </div>
                          <div className="text-xs text-text-muted capitalize mt-0.5">
                            {t.complaint_type?.replace(/_/g, " ") ?? t.ticket_type}
                          </div>
                          {cust?.address ? (
                            <div className="text-xs text-text-muted mt-1 line-clamp-2">
                              {cust.address}
                            </div>
                          ) : null}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <Badge
                            tone={
                              t.priority === "urgent"
                                ? "danger"
                                : t.priority === "high"
                                  ? "warning"
                                  : t.status === "in_progress"
                                    ? "accent"
                                    : "default"
                            }
                          >
                            {t.priority}
                          </Badge>
                          <div className="text-xs text-text-muted font-mono">{ago}</div>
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
  value: number;
  tone?: "warning" | "default";
}) {
  const accent = tone === "warning" ? "text-warning" : "text-text";
  return (
    <div className="bg-surface border border-border rounded-lg p-4 text-center">
      <div className={`stat-hero-sm ${accent}`}>{value}</div>
      <div className="text-[10px] uppercase tracking-wider text-text-muted mt-1">{label}</div>
    </div>
  );
}
