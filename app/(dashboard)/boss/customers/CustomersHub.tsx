"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Badge, statusTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/utils";

type Row = {
  id: string;
  network_id: string;
  network_name: string;
  full_name: string;
  phone: string;
  address: string;
  area: string | null;
  account_no: string | null;
  boc_number: string | null;
  stb_number: string;
  vc_number: string | null;
  current_plan: string | null;
  plan_expiry: string | null;
  service_started_at: string | null;
  installation_date: string | null;
  status: string;
  monthly_amount: string | number | null;
};

const STATUS_FILTERS: Array<["all" | "active" | "inactive" | "cancelled" | "expired", string]> = [
  ["all", "All"],
  ["active", "Active"],
  ["inactive", "Inactive"],
  ["cancelled", "Cancelled"],
  ["expired", "Expired"]
];

export function CustomersHub({
  rows,
  networks
}: {
  rows: Row[];
  networks: Array<{ id: string; name: string }>;
}) {
  const [networkTab, setNetworkTab] = useState<string>(networks[0]?.id ?? "");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive" | "cancelled" | "expired">("all");
  const [q, setQ] = useState("");

  const filtered = useMemo(() => {
    let r = rows;
    if (networkTab) r = r.filter((x) => x.network_id === networkTab);
    if (statusFilter !== "all") r = r.filter((x) => x.status === statusFilter);
    const term = q.trim().toLowerCase();
    if (term) {
      r = r.filter((x) =>
        [x.full_name, x.phone, x.stb_number, x.vc_number, x.boc_number, x.account_no]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(term))
      );
    }
    return r;
  }, [rows, networkTab, statusFilter, q]);

  function exportCsv() {
    const url = new URL("/api/customers/export", window.location.origin);
    if (networkTab) url.searchParams.set("network_id", networkTab);
    if (statusFilter !== "all")
      url.searchParams.set("status", statusFilter);
    window.location.href = url.toString();
  }

  const counts = useMemo(() => {
    const counts: Record<string, number> = { all: 0, active: 0, inactive: 0, cancelled: 0, expired: 0 };
    for (const r of rows.filter((x) => !networkTab || x.network_id === networkTab)) {
      counts.all = (counts.all ?? 0) + 1;
      counts[r.status] = (counts[r.status] ?? 0) + 1;
    }
    return counts;
  }, [rows, networkTab]);

  return (
    <div className="space-y-4">
      <div className="flex gap-1 flex-wrap border-b border-border">
        {networks.map((n) => (
          <button
            key={n.id}
            onClick={() => setNetworkTab(n.id)}
            className={`px-4 py-2 text-sm transition border-b-2 -mb-px ${
              networkTab === n.id
                ? "border-accent text-text"
                : "border-transparent text-text-muted hover:text-text"
            }`}
          >
            {n.name}
          </button>
        ))}
      </div>

      <div className="flex gap-2 flex-wrap items-center">
        {STATUS_FILTERS.map(([key, label]) => (
          <button
            key={key}
            onClick={() => setStatusFilter(key)}
            className={`px-3 py-1.5 rounded-full text-xs transition ${
              statusFilter === key
                ? "bg-accent text-white"
                : "bg-surface border border-border text-text-muted hover:text-text"
            }`}
          >
            {label}
            <span className="ml-1.5 font-mono opacity-70">
              {(counts[key] ?? 0).toLocaleString("en-IN")}
            </span>
          </button>
        ))}
      </div>

      <div className="flex gap-2 items-center">
        <Input
          type="search"
          placeholder="Search name, phone, STB, VC, BOC, account…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-md"
        />
        <span className="text-xs text-text-muted">
          {filtered.length.toLocaleString("en-IN")} shown
        </span>
        <div className="flex-1" />
        <Button variant="outline" size="sm" onClick={exportCsv}>
          Export CSV ↓
        </Button>
      </div>

      <div className="bg-surface border border-border rounded-lg overflow-x-auto">
        <table className="w-full text-sm min-w-[1300px]">
          <thead className="text-xs uppercase tracking-wider text-text-muted bg-surface-2">
            <tr>
              <th className="text-left px-4 py-3 font-medium">STB</th>
              <th className="text-left px-4 py-3 font-medium">Customer</th>
              <th className="text-left px-4 py-3 font-medium">Phone</th>
              <th className="text-left px-4 py-3 font-medium">Area</th>
              <th className="text-left px-4 py-3 font-medium">Pack</th>
              <th className="text-left px-4 py-3 font-medium">Start</th>
              <th className="text-left px-4 py-3 font-medium">End</th>
              <th className="text-left px-4 py-3 font-medium">Amount</th>
              <th className="text-left px-4 py-3 font-medium">Status</th>
              <th className="text-left px-4 py-3 font-medium"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-5 py-10 text-center text-text-muted">
                  {rows.length === 0
                    ? "No customers yet. Click 'Import Excel' to populate."
                    : "No matches for current filters."}
                </td>
              </tr>
            ) : (
              filtered.slice(0, 500).map((c) => (
                <tr
                  key={c.id}
                  className="hover:bg-surface-2 transition"
                >
                  <td className="px-4 py-3 font-mono text-xs">{c.stb_number}</td>
                  <td className="px-4 py-3">
                    <Link href={`/customer/${c.id}`} className="hover:text-accent">
                      {c.full_name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{c.phone}</td>
                  <td className="px-4 py-3 text-xs">{c.area ?? "—"}</td>
                  <td className="px-4 py-3 text-xs">{c.current_plan ?? "—"}</td>
                  <td className="px-4 py-3 text-xs">{formatDate(c.service_started_at)}</td>
                  <td className="px-4 py-3 text-xs">
                    <ExpiryCell d={c.plan_expiry} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {formatCurrency(c.monthly_amount)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/customer/${c.id}`} className="text-xs text-accent hover:underline">
                      View
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        {filtered.length > 500 ? (
          <div className="px-4 py-3 text-xs text-text-muted bg-surface-2 border-t border-border">
            Showing first 500 of {filtered.length}. Narrow filters to see specific rows.
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ExpiryCell({ d }: { d: string | null }) {
  if (!d) return <span className="text-text-muted">—</span>;
  const days = Math.ceil((new Date(d).getTime() - Date.now()) / 86_400_000);
  const dateColor =
    days < 0 ? "text-danger" : days <= 3 ? "text-danger" : days <= 7 ? "text-warning" : "";
  const badge =
    days < 0
      ? `${Math.abs(days)}d ago`
      : days === 0
        ? "today"
        : days === 1
          ? "tomorrow"
          : `${days}d`;
  const badgeColor =
    days < 0
      ? "bg-danger/10 text-danger"
      : days <= 3
        ? "bg-danger/10 text-danger"
        : days <= 7
          ? "bg-warning/10 text-warning"
          : "bg-surface-2 text-text-muted";
  return (
    <span className="flex flex-col gap-0.5">
      <span className={dateColor}>{formatDate(d)}</span>
      <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full w-fit ${badgeColor}`}>
        {badge}
      </span>
    </span>
  );
}
