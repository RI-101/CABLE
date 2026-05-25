import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tickets — ARKS" };

const SECTORS = [
  { key: "activation",    label: "Activations",    color: "text-success" },
  { key: "complaint",     label: "Complaints",      color: "text-warning" },
  { key: "disconnection", label: "Disconnections",  color: "text-danger"  },
  { key: "special",       label: "Special / Mismatch", color: "text-accent" },
] as const;

type SectorKey = typeof SECTORS[number]["key"];

const COMPLAINT_LABELS: Record<string, string> = {
  no_signal:        "No signal",
  audio_issue:      "Audio issue",
  channel_missing:  "Channel missing",
  stb_issue:        "STB hardware",
  billing:          "Billing",
  activation_delay: "Activation delay",
  other:            "Other",
};

export default async function BossTicketsPage({
  searchParams
}: {
  searchParams: { sector?: string; status?: string; network_id?: string };
}) {
  await requireRole(["boss"]);
  const supabase = createClient();

  const sector = (searchParams.sector ?? "activation") as SectorKey;

  let q = supabase
    .from("tickets")
    .select(
      `id, ticket_type, status, priority, created_at, resolved_at,
       customer_id, network_id, complaint_type,
       payment_amount, expected_pack_price, amount_mismatch_diff,
       description, equipment_recovered,
       customers(full_name, stb_number, area),
       networks(name),
       raiser:raised_by(full_name, role),
       assignee:assigned_to(full_name, role)`
    )
    .eq("ticket_type", sector)
    .order("created_at", { ascending: false })
    .limit(300);

  if (searchParams.status)     q = q.eq("status", searchParams.status);
  if (searchParams.network_id) q = q.eq("network_id", searchParams.network_id);

  const { data: tickets }  = await q;
  const { data: allCounts } = await supabase
    .from("tickets")
    .select("ticket_type, status");
  const { data: networks } = await supabase.from("networks").select("id, name").order("name");

  // Per-sector headline counts for the tab bar
  const countsBySector = (allCounts ?? []).reduce<Record<string, number>>((acc, t) => {
    acc[t.ticket_type] = (acc[t.ticket_type] ?? 0) + 1;
    return acc;
  }, {});

  const rows = tickets ?? [];
  const open       = rows.filter((t) => ["open", "assigned", "in_progress"].includes(t.status)).length;
  const escalated  = rows.filter((t) => t.status === "escalated").length;
  const resolved   = rows.filter((t) => t.status === "resolved").length;
  const totalRevenue = sector === "activation"
    ? rows.reduce((s, t) => s + (Number(t.payment_amount) || 0), 0)
    : 0;

  // Complaint sub-type breakdown
  const complaintBreakdown: Record<string, number> = {};
  if (sector === "complaint") {
    for (const t of rows) {
      const k = t.complaint_type ?? "other";
      complaintBreakdown[k] = (complaintBreakdown[k] ?? 0) + 1;
    }
  }

  // Build status filter URL helper
  function filterHref(overrides: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged = { sector, status: searchParams.status, network_id: searchParams.network_id, ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    return `/boss/tickets?${params.toString()}`;
  }

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-7xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Tickets</h1>
        <p className="text-sm text-text-muted mt-1">
          All networks · every ticket by sector
        </p>
      </header>

      {/* Sector tabs */}
      <div className="flex gap-2 flex-wrap">
        {SECTORS.map((s) => {
          const active = sector === s.key;
          return (
            <Link
              key={s.key}
              href={filterHref({ sector: s.key, status: undefined })}
              className={[
                "flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium transition",
                active
                  ? "bg-surface border-border text-text shadow-sm"
                  : "bg-transparent border-transparent text-text-muted hover:text-text hover:border-border"
              ].join(" ")}
            >
              <span>{s.label}</span>
              <span className={`text-xs font-mono ${active ? s.color : "text-text-muted"}`}>
                {(countsBySector[s.key] ?? 0).toLocaleString("en-IN")}
              </span>
            </Link>
          );
        })}
      </div>

      {/* Sector KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Open / active"  value={open}     tone={open > 0 ? "warning" : "default"} />
        <Kpi label="Escalated"      value={escalated} tone={escalated > 0 ? "danger" : "default"} />
        <Kpi label="Resolved"       value={resolved}  tone="success" />
        {sector === "activation" ? (
          <KpiMoney label="Revenue in view" value={totalRevenue} />
        ) : (
          <Kpi label="Total in view" value={rows.length} />
        )}
      </div>

      {/* Complaint sub-breakdown */}
      {sector === "complaint" && Object.keys(complaintBreakdown).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {Object.entries(complaintBreakdown)
            .sort((a, b) => b[1] - a[1])
            .map(([type, count]) => (
              <span key={type} className="px-2.5 py-1 rounded-full bg-surface border border-border text-xs text-text-muted">
                {COMPLAINT_LABELS[type] ?? type} <span className="font-mono text-text ml-1">{count}</span>
              </span>
            ))}
        </div>
      )}

      {/* Status + Network filters */}
      <div className="flex flex-wrap gap-2 items-center">
        <span className="text-xs text-text-muted">Status:</span>
        {["", "open", "assigned", "in_progress", "escalated", "resolved"].map((s) => (
          <Link
            key={s || "all"}
            href={filterHref({ status: s || undefined })}
            className={[
              "px-3 py-1 rounded-full text-xs transition",
              (searchParams.status ?? "") === s
                ? "bg-accent text-white"
                : "bg-surface border border-border text-text-muted hover:text-text"
            ].join(" ")}
          >
            {s || "All"}
          </Link>
        ))}
        {networks && networks.length > 1 && (
          <>
            <span className="text-xs text-text-muted ml-3">Network:</span>
            <Link
              href={filterHref({ network_id: undefined })}
              className={`px-3 py-1 rounded-full text-xs transition ${!searchParams.network_id ? "bg-accent text-white" : "bg-surface border border-border text-text-muted hover:text-text"}`}
            >
              All
            </Link>
            {networks.map((n) => (
              <Link
                key={n.id}
                href={filterHref({ network_id: n.id })}
                className={`px-3 py-1 rounded-full text-xs transition ${searchParams.network_id === n.id ? "bg-accent text-white" : "bg-surface border border-border text-text-muted hover:text-text"}`}
              >
                {n.name}
              </Link>
            ))}
          </>
        )}
      </div>

      {/* Table */}
      <Card>
        <CardBody className="p-0 overflow-x-auto">
          <table className="w-full text-sm min-w-[900px]">
            <thead className="text-[10px] uppercase tracking-[0.1em] text-text-muted bg-surface-2">
              <tr>
                <th className="text-left px-5 py-3 font-medium">When</th>
                <th className="text-left px-5 py-3 font-medium">Customer</th>
                <th className="text-left px-5 py-3 font-medium">Network · Area</th>
                {sector === "complaint"     && <th className="text-left px-5 py-3 font-medium">Type</th>}
                {sector === "activation"    && <th className="text-left px-5 py-3 font-medium">Amount paid</th>}
                {sector === "special"       && <th className="text-left px-5 py-3 font-medium">Mismatch</th>}
                {sector === "disconnection" && <th className="text-left px-5 py-3 font-medium">Equipment</th>}
                <th className="text-left px-5 py-3 font-medium">Raised by</th>
                <th className="text-left px-5 py-3 font-medium">Assignee</th>
                <th className="text-left px-5 py-3 font-medium">Priority</th>
                <th className="text-left px-5 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-16 text-center text-text-muted">
                    No {sector} tickets match the filters.
                  </td>
                </tr>
              ) : (
                rows.map((t) => {
                  const cust    = (t as { customers?: { full_name?: string; stb_number?: string; area?: string } }).customers;
                  const net     = (t as { networks?: { name?: string } }).networks;
                  const raiser  = (t as { raiser?: { full_name?: string; role?: string } }).raiser;
                  const assignee= (t as { assignee?: { full_name?: string; role?: string } }).assignee;

                  return (
                    <tr key={t.id} className="hover:bg-surface-2 transition">
                      <td className="px-5 py-3 text-xs text-text-muted whitespace-nowrap">
                        <div>{new Date(t.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</div>
                        <div className="font-mono">{new Date(t.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</div>
                        {t.resolved_at && (
                          <div className="text-success text-[10px]">
                            resolved {new Date(t.resolved_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <Link href={`/customer/${t.customer_id}`} className="hover:text-accent font-medium">
                          {cust?.full_name ?? "—"}
                        </Link>
                        <div className="text-xs text-text-muted font-mono">{cust?.stb_number}</div>
                      </td>
                      <td className="px-5 py-3 text-xs">
                        <div>{net?.name ?? "—"}</div>
                        {cust?.area && <div className="text-text-muted">{cust.area}</div>}
                      </td>

                      {/* Sector-specific column */}
                      {sector === "complaint" && (
                        <td className="px-5 py-3 text-xs capitalize">
                          {COMPLAINT_LABELS[t.complaint_type ?? ""] ?? t.complaint_type ?? "—"}
                          {t.description && (
                            <div className="text-text-muted line-clamp-1 max-w-[180px]">{t.description}</div>
                          )}
                        </td>
                      )}
                      {sector === "activation" && (
                        <td className="px-5 py-3 text-sm font-mono font-medium">
                          {formatCurrency(t.payment_amount)}
                        </td>
                      )}
                      {sector === "special" && (
                        <td className="px-5 py-3 text-sm font-mono">
                          <div>Paid: {formatCurrency(t.payment_amount)}</div>
                          <div className="text-text-muted">Expected: {formatCurrency(t.expected_pack_price)}</div>
                          <div className={Number(t.amount_mismatch_diff) < 0 ? "text-danger" : "text-warning"}>
                            {Number(t.amount_mismatch_diff) > 0 ? "+" : ""}₹{t.amount_mismatch_diff}
                          </div>
                        </td>
                      )}
                      {sector === "disconnection" && (
                        <td className="px-5 py-3 text-xs">
                          {Array.isArray((t as { equipment_recovered?: string[] }).equipment_recovered) && (t as { equipment_recovered?: string[] }).equipment_recovered!.length > 0
                            ? <div className="text-success">{(t as { equipment_recovered?: string[] }).equipment_recovered!.join(", ")}</div>
                            : <span className="text-text-muted">pending</span>
                          }
                        </td>
                      )}

                      <td className="px-5 py-3 text-xs">
                        <div>{raiser?.full_name ?? "—"}</div>
                        <div className="text-text-muted capitalize">{raiser?.role}</div>
                      </td>
                      <td className="px-5 py-3 text-xs">
                        <div>{assignee?.full_name ?? "—"}</div>
                        {assignee?.role && <div className="text-text-muted capitalize">{assignee.role}</div>}
                      </td>
                      <td className="px-5 py-3">
                        <Badge tone={t.priority === "urgent" ? "danger" : t.priority === "high" ? "warning" : "default"}>
                          {t.priority}
                        </Badge>
                      </td>
                      <td className="px-5 py-3">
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

function Kpi({ label, value, tone = "default" }: { label: string; value: number; tone?: "warning" | "success" | "danger" | "default" }) {
  const color = tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : tone === "danger" ? "text-danger" : "text-text";
  return (
    <div className="bg-surface border border-border rounded-lg p-5">
      <div className="text-[10px] uppercase tracking-[0.12em] text-text-muted font-medium">{label}</div>
      <div className={`stat-hero-sm mt-2 ${color}`}>{value.toLocaleString("en-IN")}</div>
    </div>
  );
}

function KpiMoney({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-surface border border-border rounded-lg p-5">
      <div className="text-[10px] uppercase tracking-[0.12em] text-text-muted font-medium">{label}</div>
      <div className="stat-hero-sm mt-2 text-success">{formatCurrency(value)}</div>
    </div>
  );
}
