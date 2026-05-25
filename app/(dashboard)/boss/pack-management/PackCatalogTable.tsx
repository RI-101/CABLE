"use client";

import { useMemo, useState } from "react";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";

type Plan = {
  id: string;
  hathway_plan_code: string | null;
  name: string;
  mrp_price: string | number | null;
  monthly_price: string | number | null;  // LCO price
  bc_price: string | number | null;
  sd_count: number | null;
  hd_count: number | null;
  payterm_days: number;
  type_label: string | null;
};

type SortKey =
  | "name"
  | "mrp_price"
  | "monthly_price"
  | "bc_price"
  | "sd_count"
  | "hd_count"
  | "total_channels"
  | "margin"
  | "payterm_days";

const PAYTERMS = [30, 90, 180, 360];

export function PackCatalogTable({ plans }: { plans: Plan[] }) {
  const [q, setQ] = useState("");
  const [paytermFilter, setPaytermFilter] = useState<string>("");
  const [hdOnly, setHdOnly] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("mrp_price");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  // Derive broadcaster from pack name prefix (first 1-2 tokens)
  const enriched = useMemo(() => {
    return plans.map((p) => ({
      ...p,
      mrp_n: p.mrp_price != null ? Number(p.mrp_price) : null,
      lco_n: p.monthly_price != null ? Number(p.monthly_price) : null,
      bc_n: p.bc_price != null ? Number(p.bc_price) : null,
      total_channels: (p.sd_count ?? 0) + (p.hd_count ?? 0),
      margin:
        p.mrp_price != null && p.monthly_price != null
          ? Number(p.mrp_price) - Number(p.monthly_price)
          : null,
      broadcaster: p.name.split(/\s/)[0]
    }));
  }, [plans]);

  const filtered = useMemo(() => {
    let r = enriched;
    const term = q.trim().toLowerCase();
    if (term) {
      r = r.filter((p) => p.name.toLowerCase().includes(term));
    }
    if (paytermFilter) {
      r = r.filter((p) => String(p.payterm_days) === paytermFilter);
    }
    if (hdOnly) {
      r = r.filter((p) => (p.hd_count ?? 0) > 0);
    }
    return [...r].sort((a, b) => {
      let av: number | string | null;
      let bv: number | string | null;
      switch (sortKey) {
        case "name":
          av = a.name; bv = b.name; break;
        case "mrp_price":
          av = a.mrp_n; bv = b.mrp_n; break;
        case "monthly_price":
          av = a.lco_n; bv = b.lco_n; break;
        case "bc_price":
          av = a.bc_n; bv = b.bc_n; break;
        case "sd_count":
          av = a.sd_count; bv = b.sd_count; break;
        case "hd_count":
          av = a.hd_count; bv = b.hd_count; break;
        case "total_channels":
          av = a.total_channels; bv = b.total_channels; break;
        case "margin":
          av = a.margin; bv = b.margin; break;
        case "payterm_days":
          av = a.payterm_days; bv = b.payterm_days; break;
      }
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [enriched, q, paytermFilter, hdOnly, sortKey, sortDir]);

  function toggleSort(k: SortKey) {
    if (sortKey === k) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(k); setSortDir("desc"); }
  }

  function exportCsv() {
    const headers = [
      "Pack Name", "Payterm (days)", "MRP", "LCO Price", "BC Price",
      "SD Channels", "HD Channels", "Total Channels", "Operator Margin"
    ];
    const esc = (v: unknown) => {
      if (v === null || v === undefined) return "";
      const s = String(v).replace(/"/g, '""');
      return /[",\n]/.test(s) ? `"${s}"` : s;
    };
    const rows = filtered.map((p) =>
      [
        p.name, p.payterm_days, p.mrp_n, p.lco_n, p.bc_n,
        p.sd_count ?? 0, p.hd_count ?? 0, p.total_channels,
        p.margin
      ].map(esc).join(",")
    );
    const csv = [headers.map(esc).join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hathway-pack-catalog-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Summary stats for filtered set
  const summary = useMemo(() => {
    const valid = filtered.filter((p) => p.mrp_n != null);
    const mrpSum = valid.reduce((s, p) => s + (p.mrp_n ?? 0), 0);
    const lcoSum = valid.reduce((s, p) => s + (p.lco_n ?? 0), 0);
    return {
      count: filtered.length,
      avgMrp: valid.length > 0 ? mrpSum / valid.length : 0,
      avgLco: valid.length > 0 ? lcoSum / valid.length : 0,
      minMrp: valid.length > 0 ? Math.min(...valid.map((p) => p.mrp_n!)) : 0,
      maxMrp: valid.length > 0 ? Math.max(...valid.map((p) => p.mrp_n!)) : 0,
      totalHd: filtered.reduce((s, p) => s + (p.hd_count ?? 0), 0),
      totalSd: filtered.reduce((s, p) => s + (p.sd_count ?? 0), 0)
    };
  }, [filtered]);

  return (
    <div>
      <div className="px-5 py-3 border-b border-border grid sm:grid-cols-4 gap-2">
        <Input
          type="search"
          placeholder="Search pack name (e.g. 'Sun HD', 'Kannada', 'Sports')…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="sm:col-span-2"
        />
        <Select value={paytermFilter} onChange={(e) => setPaytermFilter(e.target.value)}>
          <option value="">All payterms</option>
          {PAYTERMS.map((d) => (
            <option key={d} value={String(d)}>{d} days</option>
          ))}
        </Select>
        <div className="flex items-center gap-3">
          <label className="text-xs text-text-muted inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={hdOnly}
              onChange={(e) => setHdOnly(e.target.checked)}
              className="accent-accent"
            />
            HD only
          </label>
          <Button variant="outline" size="sm" onClick={exportCsv}>Export CSV ↓</Button>
        </div>
      </div>

      <div className="px-5 py-2 border-b border-border bg-surface-2 text-xs text-text-muted grid grid-cols-2 sm:grid-cols-6 gap-2">
        <span>{summary.count} packs</span>
        <span>Avg MRP {formatCurrency(summary.avgMrp)}</span>
        <span>Avg LCO {formatCurrency(summary.avgLco)}</span>
        <span>Min {formatCurrency(summary.minMrp)} · Max {formatCurrency(summary.maxMrp)}</span>
        <span>Total SD: {summary.totalSd.toLocaleString("en-IN")}</span>
        <span>Total HD: {summary.totalHd.toLocaleString("en-IN")}</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[1100px]">
          <thead className="text-xs uppercase tracking-wider text-text-muted bg-surface-2">
            <tr>
              <Th k="name" sk={sortKey} sd={sortDir} onClick={toggleSort}>Pack Name</Th>
              <Th k="payterm_days" sk={sortKey} sd={sortDir} onClick={toggleSort}>Payterm</Th>
              <Th k="mrp_price" sk={sortKey} sd={sortDir} onClick={toggleSort}>MRP</Th>
              <Th k="monthly_price" sk={sortKey} sd={sortDir} onClick={toggleSort}>LCO Price</Th>
              <Th k="bc_price" sk={sortKey} sd={sortDir} onClick={toggleSort}>BC Price</Th>
              <Th k="margin" sk={sortKey} sd={sortDir} onClick={toggleSort}>Margin</Th>
              <Th k="sd_count" sk={sortKey} sd={sortDir} onClick={toggleSort}>SD</Th>
              <Th k="hd_count" sk={sortKey} sd={sortDir} onClick={toggleSort}>HD</Th>
              <Th k="total_channels" sk={sortKey} sd={sortDir} onClick={toggleSort}>Total ch</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-5 py-8 text-center text-text-muted">
                  No matches.
                </td>
              </tr>
            ) : (
              filtered.map((p) => (
                <tr key={p.id} className="hover:bg-surface-2 transition">
                  <td className="px-4 py-2.5 text-sm">{p.name}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone={p.payterm_days === 30 ? "default" : "accent"}>
                      {p.payterm_days}d
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-sm">{formatCurrency(p.mrp_n)}</td>
                  <td className="px-4 py-2.5 font-mono text-sm text-success">{formatCurrency(p.lco_n)}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-text-muted">{formatCurrency(p.bc_n)}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">
                    {p.margin != null ? formatCurrency(p.margin) : "—"}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-center">{p.sd_count ?? 0}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-center">
                    {p.hd_count && p.hd_count > 0 ? (
                      <span className="text-accent">{p.hd_count}</span>
                    ) : "0"}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-center">{p.total_channels}</td>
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
  k, sk, sd, onClick, children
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
