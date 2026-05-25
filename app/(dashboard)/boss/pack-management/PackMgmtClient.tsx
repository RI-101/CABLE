"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge, statusTone } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/utils";

type Box = {
  id: string;
  customer_id: string;
  network_id: string;
  is_main: boolean;
  tv_label: string | null;
  stb_number: string;
  vc_number: string | null;
  boc_number: string | null;
  mac_id: string | null;
  current_plan_name: string | null;
  monthly_amount: string | number | null;
  status: string;
  service_started_at: string | null;
  activation_date: string | null;
  plan_expiry: string | null;
  plan_id: string | null;
  plans?: { name?: string; monthly_price?: number } | null;
  customers?: { full_name?: string; phone?: string; networks?: { name?: string } } | null;
};

type Plan = {
  id: string;
  network_id: string;
  hathway_plan_code: string | null;
  name: string;
  monthly_price: number | string;
  category: string | null;
};

export function PackMgmtClient({
  boxes,
  networks,
  plans
}: {
  boxes: Box[];
  networks: Array<{ id: string; name: string }>;
  plans: Plan[];
}) {
  const [q, setQ] = useState("");
  const [netFilter, setNetFilter] = useState("");
  const [tvFilter, setTvFilter] = useState<"all" | "main" | "secondary">("all");
  const [statusFilter, setStatusFilter] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const filtered = useMemo(() => {
    let r = boxes;
    const t = q.trim().toLowerCase();
    if (t) {
      r = r.filter((b) =>
        [
          b.stb_number,
          b.vc_number,
          b.boc_number,
          b.mac_id,
          b.tv_label,
          b.customers?.full_name,
          b.customers?.phone
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(t))
      );
    }
    if (netFilter) r = r.filter((b) => b.network_id === netFilter);
    if (tvFilter === "main") r = r.filter((b) => b.is_main);
    if (tvFilter === "secondary") r = r.filter((b) => !b.is_main);
    if (statusFilter) r = r.filter((b) => b.status === statusFilter);
    return r;
  }, [boxes, q, netFilter, tvFilter, statusFilter]);

  async function trigger(box: Box, action: "activate" | "deactivate") {
    setBusy(box.id + action);
    setMsg(null);
    try {
      const res = await fetch(`/api/automation/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: box.customer_id,
          reason: action === "deactivate" ? "manual via pack mgmt" : undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMsg({ kind: "ok", text: `${action} queued for STB ${box.stb_number}` });
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-sm font-medium">
            Subscriber TVs ({filtered.length} of {boxes.length})
          </h2>
          {msg ? (
            <span
              className={`text-xs px-2 py-1 rounded-md ${
                msg.kind === "ok"
                  ? "text-success bg-success/10 border border-success/30"
                  : "text-danger bg-danger/10 border border-danger/30"
              }`}
            >
              {msg.text}
            </span>
          ) : null}
        </div>
      </CardHeader>
      <CardBody className="p-0">
        <div className="px-5 py-3 border-b border-border grid sm:grid-cols-4 gap-2">
          <Input
            type="search"
            placeholder="Search STB / VC / BOC / name / phone…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="sm:col-span-2"
          />
          <Select value={netFilter} onChange={(e) => setNetFilter(e.target.value)}>
            <option value="">All networks</option>
            {networks.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </Select>
          <div className="flex gap-2">
            <Select value={tvFilter} onChange={(e) => setTvFilter(e.target.value as "all" | "main" | "secondary")}>
              <option value="all">All TVs</option>
              <option value="main">Main TV only</option>
              <option value="secondary">Secondary only</option>
            </Select>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="suspended">Suspended</option>
              <option value="expired">Expired</option>
              <option value="hold">Hold</option>
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[1100px]">
            <thead className="text-xs uppercase tracking-wider text-text-muted bg-surface-2">
              <tr>
                <th className="text-left px-5 py-3 font-medium">TV</th>
                <th className="text-left px-5 py-3 font-medium">Customer</th>
                <th className="text-left px-5 py-3 font-medium">Network</th>
                <th className="text-left px-5 py-3 font-medium">STB / VC / BOC</th>
                <th className="text-left px-5 py-3 font-medium">Plan</th>
                <th className="text-left px-5 py-3 font-medium">Service Start</th>
                <th className="text-left px-5 py-3 font-medium">Expires</th>
                <th className="text-left px-5 py-3 font-medium">Status</th>
                <th className="text-right px-5 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-12 text-center text-text-muted">
                    {boxes.length === 0
                      ? "No TVs registered yet. Add customers to populate this."
                      : "No matches."}
                  </td>
                </tr>
              ) : (
                filtered.map((b) => (
                  <tr key={b.id} className="hover:bg-surface-2 transition">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        {b.is_main ? (
                          <Badge tone="accent">Main</Badge>
                        ) : (
                          <Badge>Secondary</Badge>
                        )}
                        <span className="text-xs text-text-muted">{b.tv_label}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <Link
                        href={`/customer/${b.customer_id}`}
                        className="hover:text-accent"
                      >
                        {b.customers?.full_name ?? b.customer_id.slice(0, 8)}
                      </Link>
                      <div className="text-xs text-text-muted font-mono mt-0.5">
                        {b.customers?.phone}
                      </div>
                    </td>
                    <td className="px-5 py-3 text-xs text-text-muted">
                      {b.customers?.networks?.name}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs leading-relaxed">
                      <div>STB: {b.stb_number}</div>
                      {b.vc_number ? <div>VC:&nbsp;&nbsp; {b.vc_number}</div> : null}
                      {b.boc_number ? <div>BOC: {b.boc_number}</div> : null}
                    </td>
                    <td className="px-5 py-3 text-xs">
                      <div>{b.plans?.name ?? b.current_plan_name ?? "—"}</div>
                      <div className="text-text-muted font-mono mt-0.5">
                        {formatCurrency(b.monthly_amount)}
                      </div>
                    </td>
                    <td className="px-5 py-3 text-xs">
                      {formatDate(b.service_started_at)}
                    </td>
                    <td className="px-5 py-3 text-xs">
                      <ExpiryCell d={b.plan_expiry} />
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={statusTone(b.status)}>{b.status}</Badge>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {b.status === "active" ? (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => trigger(b, "deactivate")}
                          disabled={busy === b.id + "deactivate"}
                        >
                          {busy === b.id + "deactivate" ? "…" : "Deactivate"}
                        </Button>
                      ) : (
                        <Button
                          variant="success"
                          size="sm"
                          onClick={() => trigger(b, "activate")}
                          disabled={busy === b.id + "activate"}
                        >
                          {busy === b.id + "activate" ? "…" : "Activate"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </CardBody>
    </Card>
  );
}

function ExpiryCell({ d }: { d: string | null }) {
  if (!d) return <span>—</span>;
  const days = Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);
  const tone = days < 0 ? "text-danger" : days <= 7 ? "text-warning" : "";
  return (
    <span className={tone}>
      {formatDate(d)}
      {days < 0
        ? ` · ${Math.abs(days)}d ago`
        : days <= 30
          ? ` · ${days}d`
          : ""}
    </span>
  );
}
