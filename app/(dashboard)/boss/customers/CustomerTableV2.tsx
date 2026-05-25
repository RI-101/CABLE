"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge, statusTone } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/utils";

type Row = {
  id: string;
  full_name: string;
  phone: string;
  whatsapp: string | null;
  address: string;
  area: string | null;
  account_no: string | null;
  boc_number: string | null;
  stb_number: string;
  vc_number: string | null;
  current_plan: string | null;
  plan_expiry: string | null;
  service_started_at: string | null;
  status: string;
  monthly_amount: string | number | null;
  last_recharge_date: string | null;
  last_recharge_amount: string | number | null;
  secondary_tv_count: number;
  created_at: string;
  network_id: string;
  network_name: string;
};

type SortKey =
  | "full_name"
  | "network_name"
  | "stb_number"
  | "status"
  | "service_started_at"
  | "plan_expiry"
  | "monthly_amount"
  | "last_recharge_date";

export function CustomerTableV2({
  rows,
  networks
}: {
  rows: Row[];
  networks: Array<{ id: string; name: string }>;
}) {
  const [q, setQ] = useState("");
  const [networkFilter, setNetworkFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [sortKey, setSortKey] = useState<SortKey>("full_name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const filtered = useMemo(() => {
    let r = rows;
    const term = q.trim().toLowerCase();
    if (term) {
      r = r.filter((x) =>
        [
          x.full_name,
          x.phone,
          x.whatsapp,
          x.stb_number,
          x.vc_number,
          x.boc_number,
          x.account_no,
          x.address,
          x.area,
          x.current_plan
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(term))
      );
    }
    if (networkFilter) r = r.filter((x) => x.network_id === networkFilter);
    if (statusFilter) r = r.filter((x) => x.status === statusFilter);

    return [...r].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [rows, q, networkFilter, statusFilter, sortKey, sortDir]);

  function toggleSort(k: SortKey) {
    if (sortKey === k) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(k);
      setSortDir("asc");
    }
  }

  function exportCsv() {
    const url = new URL("/api/customers/export", window.location.origin);
    if (networkFilter) url.searchParams.set("network_id", networkFilter);
    if (statusFilter) url.searchParams.set("status", statusFilter);
    window.location.href = url.toString();
  }

  return (
    <div className="space-y-3">
      <div className="grid sm:grid-cols-4 gap-3">
        <Input
          type="search"
          placeholder="Search name, phone, STB, VC, BOC, account, address…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="sm:col-span-2"
        />
        <Select value={networkFilter} onChange={(e) => setNetworkFilter(e.target.value)}>
          <option value="">All networks</option>
          {networks.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </Select>
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="suspended">Suspended</option>
          <option value="expired">Expired</option>
        </Select>
      </div>

      <div className="flex items-center justify-between text-xs text-text-muted">
        <span>
          {filtered.length} of {rows.length} shown
        </span>
        <Button variant="outline" size="sm" onClick={exportCsv}>
          Export CSV ↓
        </Button>
      </div>

      <div className="bg-surface border border-border rounded-lg overflow-x-auto">
        <table className="w-full text-sm min-w-[1400px]">
          <thead className="text-xs uppercase tracking-wider text-text-muted bg-surface-2">
            <tr>
              <Th k="full_name" sk={sortKey} sd={sortDir} onClick={toggleSort}>
                Customer
              </Th>
              <Th k="network_name" sk={sortKey} sd={sortDir} onClick={toggleSort}>
                Network
              </Th>
              <th className="text-left px-4 py-3 font-medium">Phone</th>
              <th className="text-left px-4 py-3 font-medium">Address</th>
              <th className="text-left px-4 py-3 font-medium">Account</th>
              <th className="text-left px-4 py-3 font-medium">BOC</th>
              <Th k="stb_number" sk={sortKey} sd={sortDir} onClick={toggleSort}>
                Main STB
              </Th>
              <th className="text-left px-4 py-3 font-medium">VC</th>
              <th className="text-left px-4 py-3 font-medium">Package</th>
              <Th k="service_started_at" sk={sortKey} sd={sortDir} onClick={toggleSort}>
                Start
              </Th>
              <Th k="plan_expiry" sk={sortKey} sd={sortDir} onClick={toggleSort}>
                End
              </Th>
              <Th k="monthly_amount" sk={sortKey} sd={sortDir} onClick={toggleSort}>
                Monthly
              </Th>
              <th className="text-left px-4 py-3 font-medium">Sec TVs</th>
              <Th k="status" sk={sortKey} sd={sortDir} onClick={toggleSort}>
                Status
              </Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={14} className="px-5 py-12 text-center text-text-muted">
                  {rows.length === 0
                    ? "No customers yet. Add your first one above."
                    : "No matches for the current filters."}
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.id} className="hover:bg-surface-2 transition">
                  <td className="px-4 py-3">
                    <Link href={`/customer/${c.id}`} className="hover:text-accent">
                      {c.full_name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-text-muted">{c.network_name}</td>
                  <td className="px-4 py-3 font-mono text-xs">{c.phone}</td>
                  <td className="px-4 py-3 text-xs max-w-[200px] truncate" title={c.address}>
                    {c.address}
                    {c.area ? ` · ${c.area}` : ""}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{c.account_no ?? "—"}</td>
                  <td className="px-4 py-3 font-mono text-xs">{c.boc_number ?? "—"}</td>
                  <td className="px-4 py-3 font-mono text-xs">{c.stb_number}</td>
                  <td className="px-4 py-3 font-mono text-xs">{c.vc_number ?? "—"}</td>
                  <td className="px-4 py-3 text-xs">{c.current_plan ?? "—"}</td>
                  <td className="px-4 py-3 text-xs">{formatDate(c.service_started_at)}</td>
                  <td className="px-4 py-3 text-xs">
                    <ExpiryCell d={c.plan_expiry} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {formatCurrency(c.monthly_amount)}
                  </td>
                  <td className="px-4 py-3 text-center font-mono text-xs">
                    {c.secondary_tv_count > 0 ? (
                      <Badge tone="accent">+{c.secondary_tv_count}</Badge>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Th({
  k,
  sk,
  sd,
  onClick,
  children
}: {
  k: SortKey;
  sk: SortKey;
  sd: "asc" | "desc";
  onClick: (k: SortKey) => void;
  children: React.ReactNode;
}) {
  const active = sk === k;
  return (
    <th
      className="text-left px-4 py-3 font-medium cursor-pointer select-none hover:text-text"
      onClick={() => onClick(k)}
    >
      <span className="inline-flex items-center gap-1">
        {children}
        {active ? <span className="text-accent">{sd === "asc" ? "↑" : "↓"}</span> : null}
      </span>
    </th>
  );
}

function ExpiryCell({ d }: { d: string | null }) {
  if (!d) return <span className="text-text-muted">—</span>;
  const days = Math.ceil((new Date(d).getTime() - Date.now()) / 86_400_000);
  const dateColor =
    days < 0 ? "text-danger" : days <= 3 ? "text-danger" : days <= 7 ? "text-warning" : "";
  const badge =
    days < 0
      ? `expired ${Math.abs(days)}d ago`
      : days === 0
        ? "expires today"
        : days === 1
          ? "tomorrow"
          : `${days}d left`;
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
