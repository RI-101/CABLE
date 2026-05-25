import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge, statusTone } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";

export const dynamic = "force-dynamic";
export const metadata = { title: "Complaints — ARKS" };

export default async function CallCenterComplaintsPage() {
  await requireRole(["callcenter", "boss"]);
  const supabase = createClient();

  const { data: complaints } = await supabase
    .from("complaints")
    .select(
      "id, customer_id, type, description, status, priority, sla_deadline, created_at, customers(full_name, stb_number)"
    )
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-5xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Complaints</h1>
      </header>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">All complaints ({complaints?.length ?? 0})</h2>
        </CardHeader>
        <CardBody className="p-0">
          {!complaints || complaints.length === 0 ? (
            <div className="px-5 py-10 text-center text-text-muted text-sm">
              No complaints filed yet.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {complaints.map((c) => {
                const cust = (c as { customers?: { full_name?: string; stb_number?: string } })
                  .customers;
                const overdue =
                  c.sla_deadline && new Date(c.sla_deadline).getTime() < Date.now() &&
                  !["resolved"].includes(c.status);
                return (
                  <li key={c.id} className="px-5 py-3 hover:bg-surface-2 transition">
                    <Link
                      href={`/customer/${c.customer_id}`}
                      className="flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm">
                          <span className="capitalize">{c.type.replace(/_/g, " ")}</span>
                          <span className="text-text-muted"> · {cust?.full_name}</span>
                          <span className="text-text-muted font-mono"> · {cust?.stb_number}</span>
                        </div>
                        <div className="text-xs text-text-muted mt-1 line-clamp-1">
                          {c.description}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {overdue ? <Badge tone="danger">overdue</Badge> : null}
                        <Badge tone={statusTone(c.priority)}>{c.priority}</Badge>
                        <Badge tone={statusTone(c.status)}>{c.status}</Badge>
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
