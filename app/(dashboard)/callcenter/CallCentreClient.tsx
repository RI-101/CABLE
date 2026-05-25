"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge, statusTone } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/utils";

type Plan = {
  id: string;
  name: string;
  monthly_price: number | string | null;
  mrp_price: number | string | null;
  payterm_days: number | null;
  category: string | null;
  network_id: string | null;
};

type Customer = {
  id: string;
  full_name: string;
  phone: string;
  address: string;
  area: string | null;
  stb_number: string;
  current_plan: string | null;
  monthly_amount: string | number | null;
  outstanding_balance?: string | number | null;
  status: string;
  plan_expiry: string | null;
  network_id: string;
};

type Mode = null | "complaint" | "activation" | "disconnection";

export function CallCentreClient({
  plans,
  networkId,
  currentUserId,
  expiringCustomers = []
}: {
  plans: Plan[];
  networkId: string | null;
  currentUserId: string;
  expiringCustomers?: Customer[];
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Customer | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      return;
    }
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/customers/search?q=${encodeURIComponent(term)}&limit=15`,
          { signal: ctrl.signal }
        );
        const data = await res.json();
        if (res.ok) setResults(data.customers ?? []);
      } catch {}
      setLoading(false);
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  async function raiseDisconnection(form: FormData) {
    if (!selected) return;
    setSubmitting(true);
    setMsg(null);
    try {
      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: selected.id,
          ticket_type: "disconnection",
          description: form.get("description") || undefined,
          priority: "normal"
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMsg({ kind: "ok", text: "Disconnection raised — field employee will collect STB" });
      setMode(null);
      setSelected(null);
      setQ("");
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setSubmitting(false);
    }
  }

  async function raiseComplaint(form: FormData) {
    if (!selected) return;
    setSubmitting(true);
    setMsg(null);
    try {
      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: selected.id,
          ticket_type: "complaint",
          complaint_type: form.get("complaint_type"),
          description: form.get("description") || undefined,
          screenshot_url: form.get("screenshot_url") || undefined,
          priority: form.get("priority")
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMsg({ kind: "ok", text: "Complaint raised — auto-assigned to field" });
      setMode(null);
      setSelected(null);
      setQ("");
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setSubmitting(false);
    }
  }

  async function raiseActivation(form: FormData) {
    if (!selected) return;
    setSubmitting(true);
    setMsg(null);
    try {
      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: selected.id,
          ticket_type: "activation",
          payment_amount: Number(form.get("payment_amount")),
          payment_method: form.get("payment_method"),
          payment_reference: form.get("payment_reference") || undefined,
          pack_id: form.get("pack_id") || undefined,
          override_reason: form.get("override_reason") || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMsg({
        kind: "ok",
        text: data.escalation_reason === "automation_disabled"
          ? "Automation is OFF — ticket sent to Pack Manager for manual activation"
          : data.escalated
            ? "Amount mismatch detected → escalated to Pack Manager"
            : "Activation queued — automation will run shortly"
      });
      setMode(null);
      setSelected(null);
      setQ("");
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setSubmitting(false);
    }
  }

  const filteredPlans = plans.filter((p) => !networkId || p.network_id === networkId);
  // Dedupe by name to avoid showing 3 entries (one per network) for the same pack
  const uniquePlans = filteredPlans.reduce<Plan[]>((acc, p) => {
    if (!acc.find((x) => x.name === p.name && x.payterm_days === p.payterm_days)) acc.push(p);
    return acc;
  }, []);

  return (
    <>
      {/* Proactive renewal list */}
      {expiringCustomers.length > 0 && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium">Renewing soon — call these customers</h2>
              <span className="text-xs text-text-muted">{expiringCustomers.length} customers in next 3 days</span>
            </div>
          </CardHeader>
          <CardBody className="p-0">
            <ul className="divide-y divide-border">
              {expiringCustomers.map((c) => {
                const days = c.plan_expiry
                  ? Math.ceil((new Date(c.plan_expiry).getTime() - Date.now()) / 86400000)
                  : null;
                const daysLabel =
                  days === null ? "unknown" :
                  days < 0 ? `${Math.abs(days)}d overdue` :
                  days === 0 ? "today" : days === 1 ? "tomorrow" : `${days} days`;
                const col = days !== null && days <= 0 ? "text-danger" : days !== null && days <= 1 ? "text-warning" : "text-text-muted";
                return (
                  <li key={c.id} className="flex items-center justify-between px-4 py-3 gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{c.full_name}</div>
                      <div className="text-xs text-text-muted font-mono">
                        {c.phone} · {c.area ?? "—"} · {formatCurrency(c.monthly_amount)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`text-xs font-medium ${col}`}>{daysLabel}</span>
                      <a href={`tel:${c.phone}`} className="text-xs px-2 py-1 rounded bg-surface border border-border hover:border-accent/50 transition">Call</a>
                      <button
                        onClick={() => { setSelected(c); setMode("activation"); setMsg(null); setQ(""); }}
                        className="text-xs px-2 py-1 rounded bg-accent/10 border border-accent/30 text-accent hover:bg-accent/20 transition"
                      >
                        Activate
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Find a customer</h2>
        </CardHeader>
        <CardBody>
          <Input
            type="search"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name, phone, STB or VC number…"
            className="h-11 text-base"
          />
          {q.trim().length >= 2 ? (
            <div className="mt-3 bg-bg border border-border rounded-md max-h-[24rem] overflow-auto">
              {loading && results.length === 0 ? (
                <div className="px-4 py-6 text-sm text-text-muted text-center">Searching…</div>
              ) : results.length === 0 ? (
                <div className="px-4 py-6 text-sm text-text-muted text-center">
                  No matches for &quot;{q}&quot;
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {results.map((c) => (
                    <li key={c.id}>
                      <button
                        onClick={() => {
                          setSelected(c);
                          setMode(null);
                          setMsg(null);
                        }}
                        className="w-full text-left flex items-center justify-between px-4 py-3 hover:bg-surface-2 transition"
                      >
                        <div className="min-w-0">
                          <div className="truncate">{c.full_name}</div>
                          <div className="text-xs text-text-muted font-mono mt-0.5">
                            {c.phone} · STB {c.stb_number}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </CardBody>
      </Card>

      {msg ? (
        <div
          className={`text-sm px-4 py-3 rounded-md border ${
            msg.kind === "ok"
              ? "text-success border-success/30 bg-success/10"
              : "text-danger border-danger/30 bg-danger/10"
          }`}
        >
          {msg.text}
        </div>
      ) : null}

      {selected ? (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <div className="font-medium">{selected.full_name}</div>
                <div className="text-xs text-text-muted font-mono mt-0.5">
                  STB {selected.stb_number} · {selected.phone}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={statusTone(selected.status)}>{selected.status}</Badge>
                <Link href={`/customer/${selected.id}`} className="text-xs text-accent hover:underline">
                  View profile →
                </Link>
              </div>
            </div>
          </CardHeader>
          <CardBody className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              <KV k="Current plan" v={selected.current_plan ?? "—"} />
              <div>
                <div className="text-xs text-text-muted">Plan expires</div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <span>{formatDate(selected.plan_expiry)}</span>
                  {selected.plan_expiry ? (() => {
                    const days = Math.ceil(
                      (new Date(selected.plan_expiry).getTime() - Date.now()) / 86_400_000
                    );
                    const label =
                      days < 0 ? `expired ${Math.abs(days)}d ago` :
                      days === 0 ? "today" :
                      days === 1 ? "tomorrow" :
                      `${days} days`;
                    const col =
                      days < 0 ? "text-danger" :
                      days <= 3 ? "text-danger" :
                      days <= 7 ? "text-warning" : "text-text-muted";
                    return <span className={`text-xs font-medium ${col}`}>{label}</span>;
                  })() : null}
                </div>
              </div>
              <KV k="Monthly amount" v={formatCurrency(selected.monthly_amount)} />
              <KV k="Area" v={selected.area ?? "—"} />
              {Number(selected.outstanding_balance ?? 0) > 0 && (
                <div className="sm:col-span-2">
                  <div className="text-xs text-text-muted">Outstanding balance</div>
                  <div className="mt-0.5 text-danger font-mono font-medium">
                    {formatCurrency(selected.outstanding_balance)} owed from previous underpayment
                  </div>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setMode("complaint")}>Raise complaint</Button>
              <Button onClick={() => setMode("activation")} variant="success">Raise activation</Button>
              <Button onClick={() => setMode("disconnection")} variant="danger">Disconnection</Button>
              <Button onClick={() => setSelected(null)} variant="ghost">Cancel</Button>
            </div>

            {mode === "complaint" ? (
              <form action={raiseComplaint} className="bg-surface-2 border border-border rounded-md p-4 space-y-3 mt-3">
                <div className="font-medium text-sm">Complaint details</div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-text-muted block mb-1">Type</label>
                    <Select name="complaint_type" defaultValue="no_signal" required>
                      <option value="no_signal">No signal</option>
                      <option value="audio_issue">Audio issue</option>
                      <option value="channel_missing">Channel missing</option>
                      <option value="stb_issue">STB hardware</option>
                      <option value="billing">Billing</option>
                      <option value="activation_delay">Activation delay</option>
                      <option value="other">Other</option>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs text-text-muted block mb-1">Priority</label>
                    <Select name="priority" defaultValue="normal">
                      <option value="low">Low</option>
                      <option value="normal">Normal</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </Select>
                  </div>
                </div>
                <div>
                  <label className="text-xs text-text-muted block mb-1">Description</label>
                  <Textarea name="description" rows={3} required />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={submitting}>
                    {submitting ? "Filing…" : "Submit"}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setMode(null)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : null}

            {mode === "disconnection" ? (
              <form action={raiseDisconnection} className="bg-surface-2 border border-border rounded-md p-4 space-y-3 mt-3">
                <div className="font-medium text-sm text-danger">Disconnection request</div>
                <p className="text-xs text-text-muted">
                  A field employee will be dispatched to collect the STB box and equipment from the customer.
                </p>
                <div>
                  <label className="text-xs text-text-muted block mb-1">Reason / notes</label>
                  <Textarea name="description" rows={2} placeholder="Customer requested disconnection. Reason: moving house." required />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" variant="danger" disabled={submitting}>
                    {submitting ? "Raising…" : "Confirm disconnection"}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setMode(null)}>Cancel</Button>
                </div>
              </form>
            ) : null}

            {mode === "activation" ? (
              <form
                action={raiseActivation}
                className="bg-surface-2 border border-border rounded-md p-4 space-y-3 mt-3"
              >
                <div className="font-medium text-sm">Activation ticket</div>
                <div className="text-xs text-text-muted">
                  Amount must be within ±₹5 of the pack price, otherwise it gets
                  routed to the Pack Manager for verification.
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-text-muted block mb-1">Pack</label>
                    <Select name="pack_id" defaultValue="">
                      <option value="">Use current pack ({formatCurrency(selected.monthly_amount)})</option>
                      {uniquePlans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {formatCurrency(p.mrp_price ?? p.monthly_price)}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs text-text-muted block mb-1">
                      Amount received from customer (₹)
                    </label>
                    <Input name="payment_amount" type="number" step="0.01" min="0" required />
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-text-muted block mb-1">Payment method</label>
                    <Select name="payment_method" defaultValue="upi" required>
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="bank_transfer">Bank transfer</option>
                      <option value="other">Other</option>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs text-text-muted block mb-1">
                      Reference number (optional)
                    </label>
                    <Input name="payment_reference" placeholder="UPI txn ID, cheque #" />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-text-muted block mb-1">
                    Override reason (only if you want to skip the amount check)
                  </label>
                  <Input name="override_reason" placeholder="e.g. partial payment agreed" />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" variant="success" disabled={submitting}>
                    {submitting ? "Submitting…" : "Submit activation"}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setMode(null)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : null}
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-text-muted">{k}</div>
      <div className="mt-0.5">{v}</div>
    </div>
  );
}
