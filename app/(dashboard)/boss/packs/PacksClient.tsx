"use client";

import { useMemo, useState } from "react";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";

type Pack = {
  id: string;
  network_id: string | null;
  hathway_plan_code: string | null;
  name: string;
  mrp_price: number | string | null;
  monthly_price: number | string | null;
  bc_price: number | string | null;
  sd_count: number | null;
  hd_count: number | null;
  payterm_days: number | null;
  type_label: string | null;
  category: string | null;
  is_offering: boolean;
};

export function PacksClient({
  packs,
  networks
}: {
  packs: Pack[];
  networks: Array<{ id: string; name: string }>;
}) {
  const [q, setQ] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [paytermFilter, setPaytermFilter] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [updating, setUpdating] = useState<string | null>(null);
  const [packs2, setPacks2] = useState(packs);

  const filtered = useMemo(() => {
    let r = packs2;
    if (!showHidden) r = r.filter((p) => p.is_offering);
    const term = q.trim().toLowerCase();
    if (term) r = r.filter((p) => p.name.toLowerCase().includes(term));
    if (categoryFilter) r = r.filter((p) => p.category === categoryFilter);
    if (paytermFilter) r = r.filter((p) => String(p.payterm_days) === paytermFilter);
    return r;
  }, [packs2, q, categoryFilter, paytermFilter, showHidden]);

  const categories = Array.from(new Set(packs2.map((p) => p.category).filter(Boolean))) as string[];
  const payterms = Array.from(new Set(packs2.map((p) => p.payterm_days).filter(Boolean))) as number[];

  async function toggle(packId: string, newValue: boolean) {
    setUpdating(packId);
    try {
      const r = await fetch(`/api/packs?id=${packId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_offering: newValue })
      });
      if (r.ok) {
        // Update local state for ALL packs with same code+payterm (mirrored across networks)
        const me = packs2.find((p) => p.id === packId);
        if (me) {
          setPacks2((xs) =>
            xs.map((p) =>
              p.hathway_plan_code === me.hathway_plan_code && p.payterm_days === me.payterm_days
                ? { ...p, is_offering: newValue }
                : p
            )
          );
        }
      }
    } finally {
      setUpdating(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center">
        <Input
          type="search"
          placeholder="Search packs by name…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-xs"
        />
        <Select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="max-w-xs"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </Select>
        <Select
          value={paytermFilter}
          onChange={(e) => setPaytermFilter(e.target.value)}
          className="max-w-xs"
        >
          <option value="">All durations</option>
          {payterms.map((d) => (
            <option key={d} value={d}>{d} days</option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={showHidden}
            onChange={(e) => setShowHidden(e.target.checked)}
            className="rounded"
          />
          Show hidden
        </label>
        <span className="text-xs text-text-muted ml-auto">{filtered.length} packs</span>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {filtered.map((p) => (
          <div
            key={p.id}
            className={`bg-surface-2 border rounded-md p-3 transition ${
              p.is_offering ? "border-border" : "border-border opacity-60"
            }`}
          >
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="text-sm font-medium min-w-0 truncate">{p.name}</div>
              <Badge tone={p.is_offering ? "success" : "default"}>
                {p.is_offering ? "offering" : "hidden"}
              </Badge>
            </div>
            <div className="text-xs text-text-muted font-mono mb-2">
              {p.hathway_plan_code} · {p.payterm_days}d · {p.category}
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <div className="text-text-muted">MRP</div>
                <div className="font-mono">{formatCurrency(p.mrp_price)}</div>
              </div>
              <div>
                <div className="text-text-muted">LCO</div>
                <div className="font-mono">{formatCurrency(p.monthly_price)}</div>
              </div>
              <div>
                <div className="text-text-muted">BC</div>
                <div className="font-mono">{formatCurrency(p.bc_price)}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs mt-2 mb-3">
              <div>
                <span className="text-text-muted">SD:</span>{" "}
                <span className="font-mono">{p.sd_count ?? 0}</span>
              </div>
              <div>
                <span className="text-text-muted">HD:</span>{" "}
                <span className="font-mono">{p.hd_count ?? 0}</span>
              </div>
            </div>
            <Button
              variant={p.is_offering ? "outline" : "default"}
              size="sm"
              className="w-full"
              onClick={() => toggle(p.id, !p.is_offering)}
              disabled={updating === p.id}
            >
              {updating === p.id ? "…" : p.is_offering ? "Hide from offering" : "Set as offering"}
            </Button>
          </div>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-10 text-text-muted text-sm">
          No packs match the current filters.
        </div>
      ) : null}
    </div>
  );
}
