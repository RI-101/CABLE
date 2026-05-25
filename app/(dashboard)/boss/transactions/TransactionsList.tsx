"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";
import { Select } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";

type Transaction = {
  id: string;
  kind: string;
  customer_id: string | null;
  customer_name: string | null;
  stb_number: string | null;
  network_id: string | null;
  network_name: string | null;
  amount: number | null;
  detail_type: string | null;
  reference: string | null;
  status: string;
  happened_at: string;
};

export function TransactionsList() {
  const [data, setData] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [kindFilter, setKindFilter] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    const url = new URL("/api/transactions", window.location.origin);
    url.searchParams.set("limit", "200");
    if (kindFilter) url.searchParams.set("kind", kindFilter);
    fetch(url.toString(), { signal: ctrl.signal })
      .then((r) => r.json())
      .then((d) => setData(d.transactions ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [kindFilter]);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Transaction timeline</h2>
          <Select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
            className="max-w-xs"
          >
            <option value="">All events</option>
            <option value="payment">Payments only</option>
            <option value="job_activate">Activations</option>
            <option value="job_deactivate">Deactivations</option>
            <option value="job_plan_change">Plan changes</option>
            <option value="job_dashboard_sync">Hathway syncs</option>
          </Select>
        </div>
      </CardHeader>
      <CardBody className="p-0">
        {loading ? (
          <div className="px-5 py-8 text-center text-text-muted text-sm">Loading…</div>
        ) : data.length === 0 ? (
          <div className="px-5 py-8 text-center text-text-muted text-sm">
            No transactions yet. Once you record payments or activate/deactivate
            customers, every event will land here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wider text-text-muted bg-surface-2">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">When</th>
                  <th className="text-left px-5 py-3 font-medium">Kind</th>
                  <th className="text-left px-5 py-3 font-medium">Customer</th>
                  <th className="text-left px-5 py-3 font-medium">Network</th>
                  <th className="text-left px-5 py-3 font-medium">Detail</th>
                  <th className="text-left px-5 py-3 font-medium">Amount</th>
                  <th className="text-left px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.map((t) => (
                  <tr key={t.id} className="hover:bg-surface-2 transition">
                    <td className="px-5 py-2.5 text-xs text-text-muted whitespace-nowrap">
                      {new Date(t.happened_at).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit"
                      })}
                    </td>
                    <td className="px-5 py-2.5">
                      <Badge tone={kindTone(t.kind)}>{niceKind(t.kind)}</Badge>
                    </td>
                    <td className="px-5 py-2.5">
                      {t.customer_id ? (
                        <Link
                          href={`/customer/${t.customer_id}`}
                          className="hover:text-accent"
                        >
                          {t.customer_name ?? t.stb_number ?? t.customer_id.slice(0, 8)}
                        </Link>
                      ) : "—"}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-text-muted">
                      {t.network_name ?? "—"}
                    </td>
                    <td className="px-5 py-2.5 text-xs">{t.detail_type}</td>
                    <td className="px-5 py-2.5 font-mono">
                      {t.amount != null ? formatCurrency(t.amount) : "—"}
                    </td>
                    <td className="px-5 py-2.5">
                      <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function niceKind(k: string): string {
  if (k === "payment") return "Payment";
  if (k.startsWith("job_")) {
    return k.slice(4).replace(/_/g, " ");
  }
  return k;
}

function kindTone(k: string): "success" | "warning" | "danger" | "accent" | "default" {
  if (k === "payment") return "success";
  if (k === "job_activate") return "accent";
  if (k === "job_deactivate") return "warning";
  if (k === "job_plan_change") return "accent";
  if (k === "job_dashboard_sync") return "default";
  return "default";
}
