"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge, statusTone } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";

/* ─── Types ─── */
type Plan = {
  id: string; name: string; monthly_price: number | string | null;
  mrp_price: number | string | null; payterm_days: number | null;
  category: string | null; network_id: string | null;
};
type Customer = {
  id: string; full_name: string; phone: string; stb_number: string;
  current_plan: string | null; monthly_amount: string | number | null;
  status: string; network_id: string;
};
type Ticket = {
  id: string; ticket_type: string; status: string; priority: string;
  customer_id: string; network_id: string; complaint_type: string | null;
  description: string | null; payment_amount: number | null;
  payment_method: string | null; expected_pack_price: number | null;
  amount_mismatch_diff: number | null; resolution_notes: string | null;
  pack_id: string | null; override_reason: string | null;
  automation_job_id: string | null; created_at: string;
  updated_at: string; resolved_at: string | null;
  customers: { full_name: string; phone: string; stb_number: string } | null;
  networks: { name: string } | null;
};

type Tab = "activation" | "complaint" | "pack_change";

const TABS: { key: Tab; label: string; icon: string; color: string; desc: string }[] = [
  { key: "activation",  label: "Activation",  icon: "⚡", color: "from-emerald-500/20 to-emerald-600/5  border-emerald-500/30", desc: "Activate or recharge a customer's connection" },
  { key: "complaint",   label: "Complaint",   icon: "📋", color: "from-amber-500/20 to-amber-600/5 border-amber-500/30",       desc: "File a complaint for signal, hardware, or billing issues" },
  { key: "pack_change", label: "Pack Change", icon: "🔄", color: "from-blue-500/20 to-blue-600/5 border-blue-500/30",          desc: "Change a customer's current plan to a different pack" },
];

const TYPE_LABELS: Record<string, string> = {
  complaint: "Complaint", activation: "Activation",
  special: "Special (mismatch)",
};

function ticketTypesForTab(tab: Tab): string[] {
  if (tab === "activation") return ["activation"];
  if (tab === "complaint") return ["complaint"];
  return ["activation", "special"];
}

/* ─── Main Component ─── */
export function TicketsClient({
  tickets, plans, networkId,
}: {
  tickets: Ticket[]; plans: Plan[];
  networkId: string | null; currentUserId: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("activation");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Customer | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); return; }
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/customers/search?q=${encodeURIComponent(term)}&limit=15`, { signal: ctrl.signal });
        const data = await res.json();
        if (res.ok) setResults(data.customers ?? []);
      } catch {}
      setLoading(false);
    }, 200);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);

  const filteredPlans = plans.filter((p) => !networkId || p.network_id === networkId);
  const uniquePlans = filteredPlans.reduce<Plan[]>((acc, p) => {
    if (!acc.find((x) => x.name === p.name && x.payterm_days === p.payterm_days)) acc.push(p);
    return acc;
  }, []);

  async function submitTicket(form: FormData, ticketType: "complaint" | "activation") {
    if (!selected) return;
    setSubmitting(true); setMsg(null);
    try {
      const body: Record<string, unknown> = { customer_id: selected.id, ticket_type: ticketType };
      if (ticketType === "complaint") {
        body.complaint_type = form.get("complaint_type");
        body.description = form.get("description") || undefined;
        body.screenshot_url = form.get("screenshot_url") || undefined;
        body.priority = form.get("priority");
      } else {
        body.payment_amount = Number(form.get("payment_amount"));
        body.payment_method = form.get("payment_method");
        body.payment_reference = form.get("payment_reference") || undefined;
        body.pack_id = form.get("pack_id") || undefined;
        body.override_reason = form.get("override_reason") || undefined;
      }
      const res = await fetch("/api/tickets", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMsg({ kind: "ok", text: ticketType === "complaint"
        ? "✓ Complaint raised — auto-assigned to field team"
        : data.escalated
          ? "⚠ Amount mismatch → escalated to Pack Manager for review"
          : "✓ Activation queued — automation will process shortly"
      });
      setSelected(null); setQ("");
      router.refresh();
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally { setSubmitting(false); }
  }

  const tabTypes = ticketTypesForTab(tab);
  const tabTickets = tickets.filter((t) => tabTypes.includes(t.ticket_type));
  const tabCounts = {
    total: tabTickets.length,
    open: tabTickets.filter((t) => ["open", "assigned", "in_progress"].includes(t.status)).length,
    escalated: tabTickets.filter((t) => t.status === "escalated").length,
    resolved: tabTickets.filter((t) => t.status === "resolved").length,
  };

  const activeTab = TABS.find((t) => t.key === tab)!;

  return (
    <div className="space-y-6">

      {/* ── Tab Cards ── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => { setTab(t.key); setMsg(null); setSelected(null); setQ(""); }}
            className={`
              group relative text-left p-4 rounded-xl border transition-all duration-200
              bg-gradient-to-br backdrop-blur-sm
              ${t.color}
              ${tab === t.key
                ? "ring-2 ring-accent/50 shadow-lg shadow-accent/5 scale-[1.02]"
                : "hover:scale-[1.01] hover:shadow-md opacity-70 hover:opacity-100"
              }
            `}
          >
            <div className="flex items-center gap-2.5 mb-1.5">
              <span className="text-xl">{t.icon}</span>
              <span className="font-semibold text-sm">{t.label}</span>
            </div>
            <p className="text-[11px] text-text-muted leading-relaxed">{t.desc}</p>
            {tab === t.key && (
              <div className="absolute top-2 right-3 w-2 h-2 rounded-full bg-accent animate-pulse" />
            )}
          </button>
        ))}
      </div>

      {/* ── Feedback Toast ── */}
      {msg ? (
        <div className={`
          flex items-center gap-3 text-sm px-5 py-3.5 rounded-xl border backdrop-blur-sm
          animate-in slide-in-from-top-2 duration-300
          ${msg.kind === "ok"
            ? "text-emerald-300 border-emerald-500/30 bg-emerald-500/10"
            : "text-red-300 border-red-500/30 bg-red-500/10"
          }
        `}>
          <span className="text-lg">{msg.kind === "ok" ? "✅" : "❌"}</span>
          <span>{msg.text}</span>
          <button onClick={() => setMsg(null)} className="ml-auto text-text-muted hover:text-text text-xs">✕</button>
        </div>
      ) : null}

      {/* ── Main Content Area ── */}
      <div className="grid lg:grid-cols-5 gap-6">

        {/* Left: Form Panel (3 cols) */}
        <div className="lg:col-span-3 space-y-4">

          {/* Section Header */}
          <div className="flex items-center gap-2">
            <span className="text-lg">{activeTab.icon}</span>
            <h2 className="font-semibold text-base">New {activeTab.label}</h2>
          </div>

          {/* Customer Search */}
          <div className="bg-surface border border-border rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border bg-surface-2/50">
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <span className="text-xs font-medium text-text-muted uppercase tracking-wider">Find Customer</span>
              </div>
            </div>
            <div className="p-4">
              <Input
                type="search" autoFocus value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search by name, phone, STB or VC number…"
                className="h-11 text-base bg-bg/50"
              />
              {q.trim().length >= 2 ? (
                <div className="mt-3 border border-border rounded-lg max-h-[18rem] overflow-auto divide-y divide-border">
                  {loading && results.length === 0 ? (
                    <div className="px-4 py-8 text-sm text-text-muted text-center">
                      <div className="inline-block w-4 h-4 border-2 border-accent/30 border-t-accent rounded-full animate-spin mr-2" />
                      Searching…
                    </div>
                  ) : results.length === 0 ? (
                    <div className="px-4 py-8 text-sm text-text-muted text-center">
                      No matches for &quot;{q}&quot;
                    </div>
                  ) : results.map((c) => (
                    <button key={c.id}
                      onClick={() => { setSelected(c); setMsg(null); setQ(""); }}
                      className="w-full text-left flex items-center justify-between px-4 py-3 hover:bg-surface-2 transition-colors">
                      <div className="min-w-0">
                        <div className="font-medium text-sm truncate">{c.full_name}</div>
                        <div className="text-xs text-text-muted font-mono mt-0.5">{c.phone} · STB {c.stb_number}</div>
                      </div>
                      <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {/* Selected Customer Card + Form */}
          {selected ? (
            <div className="bg-surface border border-border rounded-xl overflow-hidden animate-in slide-in-from-bottom-2 duration-200">
              {/* Customer info strip */}
              <div className="px-5 py-4 border-b border-border bg-gradient-to-r from-accent/5 to-transparent">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full bg-accent/20 text-accent flex items-center justify-center text-sm font-bold">
                        {selected.full_name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-semibold text-sm">{selected.full_name}</div>
                        <div className="text-xs text-text-muted font-mono">{selected.phone}</div>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
                      <span>STB <span className="font-mono text-text">{selected.stb_number}</span></span>
                      <span>Pack <span className="text-text">{selected.current_plan ?? "—"}</span></span>
                      <span>Amount <span className="text-text font-mono">{formatCurrency(selected.monthly_amount)}</span></span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge tone={statusTone(selected.status)}>{selected.status}</Badge>
                    <button onClick={() => setSelected(null)}
                      className="w-7 h-7 rounded-lg border border-border flex items-center justify-center text-text-muted hover:text-text hover:bg-surface-2 transition text-xs">
                      ✕
                    </button>
                  </div>
                </div>
              </div>

              {/* Form */}
              <div className="p-5">
                {tab === "activation" ? (
                  <ActivationForm plans={uniquePlans} selected={selected} submitting={submitting}
                    onSubmit={(fd) => submitTicket(fd, "activation")} onCancel={() => setSelected(null)} />
                ) : tab === "complaint" ? (
                  <ComplaintForm submitting={submitting}
                    onSubmit={(fd) => submitTicket(fd, "complaint")} onCancel={() => setSelected(null)} />
                ) : (
                  <PackChangeForm plans={uniquePlans} selected={selected} submitting={submitting}
                    onSubmit={(fd) => submitTicket(fd, "activation")} onCancel={() => setSelected(null)} />
                )}
              </div>
            </div>
          ) : (
            <div className="bg-surface border border-border/50 border-dashed rounded-xl px-6 py-10 text-center">
              <div className="text-3xl mb-2 opacity-40">👆</div>
              <div className="text-sm text-text-muted">Search and select a customer above to create a ticket</div>
            </div>
          )}
        </div>

        {/* Right: Status Panel (2 cols) */}
        <div className="lg:col-span-2 space-y-4">

          {/* KPI Strip */}
          <div className="flex items-center gap-2">
            <span className="text-lg">📊</span>
            <h2 className="font-semibold text-base">Status</h2>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <KpiCard label="Open" value={tabCounts.open} icon="🟡" color="border-amber-500/20 bg-amber-500/5" />
            <KpiCard label="Escalated" value={tabCounts.escalated} icon="🔴" color="border-red-500/20 bg-red-500/5" />
            <KpiCard label="Resolved" value={tabCounts.resolved} icon="🟢" color="border-emerald-500/20 bg-emerald-500/5" />
            <KpiCard label="Total" value={tabCounts.total} icon="📋" color="border-border bg-surface-2/50" />
          </div>

          {/* Ticket List */}
          <div className="bg-surface border border-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-surface-2/50 flex items-center justify-between">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wider">
                Recent {activeTab.label} Tickets
              </span>
              <span className="text-xs text-text-muted font-mono">{tabTickets.length}</span>
            </div>

            {tabTickets.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <div className="text-3xl mb-2 opacity-30">{activeTab.icon}</div>
                <div className="text-sm text-text-muted">No {activeTab.label.toLowerCase()} tickets yet</div>
                <div className="text-xs text-text-muted mt-1">Create one using the form</div>
              </div>
            ) : (
              <div className="divide-y divide-border max-h-[28rem] overflow-auto">
                {tabTickets.map((t) => {
                  const detail = t.ticket_type === "complaint"
                    ? t.complaint_type?.replace(/_/g, " ") ?? ""
                    : t.payment_amount != null ? `₹${t.payment_amount}` : "—";
                  const timeAgo = getRelativeTime(t.created_at);
                  return (
                    <div key={t.id} className="px-4 py-3 hover:bg-surface-2/50 transition-colors group">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <Badge tone={t.ticket_type === "special" ? "danger" : t.ticket_type === "activation" ? "accent" : "warning"}>
                              {TYPE_LABELS[t.ticket_type] ?? t.ticket_type}
                            </Badge>
                            <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                          </div>
                          <div className="text-sm font-medium truncate">{t.customers?.full_name ?? "—"}</div>
                          <div className="flex items-center gap-3 mt-0.5">
                            <span className="text-[11px] text-text-muted font-mono">STB {t.customers?.stb_number}</span>
                            <span className="text-[11px] text-text-muted capitalize">{detail}</span>
                          </div>
                        </div>
                        <span className="text-[11px] text-text-muted whitespace-nowrap shrink-0 pt-1">{timeAgo}</span>
                      </div>
                      {t.resolution_notes ? (
                        <div className="mt-1.5 text-xs text-text-muted bg-bg rounded-md px-2.5 py-1.5 border border-border/50 line-clamp-2">
                          💬 {t.resolution_notes}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── KPI Card ─── */
function KpiCard({ label, value, icon, color }: { label: string; value: number; icon: string; color: string }) {
  return (
    <div className={`rounded-xl border p-3.5 ${color} transition-transform hover:scale-[1.02]`}>
      <div className="flex items-center justify-between">
        <span className="text-xs text-text-muted font-medium">{label}</span>
        <span className="text-sm">{icon}</span>
      </div>
      <div className="text-2xl font-bold font-mono mt-1">{value}</div>
    </div>
  );
}

/* ─── Relative Time ─── */
function getRelativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/* ─── Sub-forms ─── */
function ActivationForm({ plans, selected, submitting, onSubmit, onCancel }: {
  plans: Plan[]; selected: Customer; submitting: boolean;
  onSubmit: (fd: FormData) => void; onCancel: () => void;
}) {
  return (
    <form action={onSubmit} className="space-y-4">
      <div className="text-xs text-text-muted bg-emerald-500/5 border border-emerald-500/20 rounded-lg px-3 py-2">
        💡 Amount must be within ±₹5 of the pack price, otherwise it gets routed to Pack Manager.
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <FieldGroup label="Pack">
          <Select name="pack_id" defaultValue="">
            <option value="">Current ({formatCurrency(selected.monthly_amount)})</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {formatCurrency(p.mrp_price ?? p.monthly_price)}</option>)}
          </Select>
        </FieldGroup>
        <FieldGroup label="Amount received (₹)">
          <Input name="payment_amount" type="number" step="0.01" min="0" required placeholder="0.00" />
        </FieldGroup>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <FieldGroup label="Payment method">
          <Select name="payment_method" defaultValue="upi" required>
            <option value="cash">Cash</option><option value="upi">UPI</option>
            <option value="bank_transfer">Bank transfer</option><option value="other">Other</option>
          </Select>
        </FieldGroup>
        <FieldGroup label="Reference (optional)">
          <Input name="payment_reference" placeholder="UPI txn ID, cheque #" />
        </FieldGroup>
      </div>
      <FieldGroup label="Override reason (optional)">
        <Input name="override_reason" placeholder="e.g. partial payment agreed" />
      </FieldGroup>
      <FormActions submitting={submitting} label="Submit activation" onCancel={onCancel} />
    </form>
  );
}

function ComplaintForm({ submitting, onSubmit, onCancel }: {
  submitting: boolean; onSubmit: (fd: FormData) => void; onCancel: () => void;
}) {
  return (
    <form action={onSubmit} className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-3">
        <FieldGroup label="Complaint type">
          <Select name="complaint_type" defaultValue="no_signal" required>
            <option value="no_signal">No signal</option><option value="audio_issue">Audio issue</option>
            <option value="channel_missing">Channel missing</option><option value="stb_issue">STB hardware</option>
            <option value="billing">Billing</option><option value="activation_delay">Activation delay</option>
            <option value="other">Other</option>
          </Select>
        </FieldGroup>
        <FieldGroup label="Priority">
          <Select name="priority" defaultValue="normal">
            <option value="low">Low</option><option value="normal">Normal</option>
            <option value="high">High</option><option value="urgent">Urgent</option>
          </Select>
        </FieldGroup>
      </div>
      <FieldGroup label="Description">
        <Textarea name="description" rows={3} required placeholder="Describe the issue in detail…" />
      </FieldGroup>
      <FieldGroup label="Screenshot URL (optional)">
        <Input name="screenshot_url" type="url" placeholder="https://…" />
      </FieldGroup>
      <FormActions submitting={submitting} label="Submit complaint" onCancel={onCancel} />
    </form>
  );
}

function PackChangeForm({ plans, selected, submitting, onSubmit, onCancel }: {
  plans: Plan[]; selected: Customer; submitting: boolean;
  onSubmit: (fd: FormData) => void; onCancel: () => void;
}) {
  return (
    <form action={onSubmit} className="space-y-4">
      <div className="text-xs text-text-muted bg-blue-500/5 border border-blue-500/20 rounded-lg px-3 py-2">
        💡 Select the new pack. This creates an activation ticket with the updated plan.
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <FieldGroup label="Current pack">
          <Input value={`${selected.current_plan ?? "None"} · ${formatCurrency(selected.monthly_amount)}`} disabled className="opacity-60" />
        </FieldGroup>
        <FieldGroup label="New pack *">
          <Select name="pack_id" required defaultValue="">
            <option value="" disabled>Select new pack…</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {formatCurrency(p.mrp_price ?? p.monthly_price)}</option>)}
          </Select>
        </FieldGroup>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <FieldGroup label="Amount received (₹)">
          <Input name="payment_amount" type="number" step="0.01" min="0" required placeholder="0.00" />
        </FieldGroup>
        <FieldGroup label="Payment method">
          <Select name="payment_method" defaultValue="upi" required>
            <option value="cash">Cash</option><option value="upi">UPI</option>
            <option value="bank_transfer">Bank transfer</option><option value="other">Other</option>
          </Select>
        </FieldGroup>
      </div>
      <FieldGroup label="Reference (optional)">
        <Input name="payment_reference" placeholder="UPI txn ID, cheque #" />
      </FieldGroup>
      <FieldGroup label="Override reason (optional)">
        <Input name="override_reason" placeholder="e.g. customer upgrading mid-cycle" />
      </FieldGroup>
      <FormActions submitting={submitting} label="Submit pack change" onCancel={onCancel} />
    </form>
  );
}

/* ─── Shared UI Pieces ─── */
function FieldGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-[11px] font-medium text-text-muted uppercase tracking-wider block mb-1.5">{label}</label>
      {children}
    </div>
  );
}

function FormActions({ submitting, label, onCancel }: { submitting: boolean; label: string; onCancel: () => void }) {
  return (
    <div className="flex gap-2 pt-2 border-t border-border/50">
      <Button type="submit" disabled={submitting} className="flex-1 sm:flex-none">
        {submitting ? (
          <span className="flex items-center gap-2">
            <span className="inline-block w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            Processing…
          </span>
        ) : label}
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
    </div>
  );
}
