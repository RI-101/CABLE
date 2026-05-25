"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type Status = {
  latest_sync_at: string | null;
  staleness_minutes: number | null;
  queued_jobs: number;
  in_progress_jobs: number;
  failed_jobs_24h: number;
};

export function SyncStatusBanner() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    try {
      const r = await fetch("/api/admin/sync-status");
      if (!r.ok) return;
      const d = await r.json();
      setS(d);
    } catch {}
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  async function syncNow() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/admin/sync-now", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Failed");
      setMsg(`Queued ${d.jobs_queued ?? 0} sync jobs`);
      setTimeout(load, 2000);
    } catch (e) {
      setMsg(`Error: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  if (!s) return null;

  const stale = (s.staleness_minutes ?? Infinity) > 60;
  const veryStale = (s.staleness_minutes ?? Infinity) > 24 * 60;

  return (
    <div className="bg-surface border border-border rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-text-muted text-xs">Hathway data</span>
        {s.latest_sync_at ? (
          <Badge tone={veryStale ? "danger" : stale ? "warning" : "success"}>
            {formatStaleness(s.staleness_minutes)}
          </Badge>
        ) : (
          <Badge tone="warning">never synced</Badge>
        )}
        {s.queued_jobs > 0 ? (
          <span className="text-xs text-text-muted">· {s.queued_jobs} queued</span>
        ) : null}
        {s.in_progress_jobs > 0 ? (
          <span className="text-xs text-text-muted">· {s.in_progress_jobs} in-progress</span>
        ) : null}
        {s.failed_jobs_24h > 0 ? (
          <Badge tone="danger">
            {s.failed_jobs_24h} failed (24h)
          </Badge>
        ) : null}
      </div>
      <div className="flex items-center gap-3">
        {msg ? <span className="text-xs text-text-muted">{msg}</span> : null}
        <Button size="sm" variant="outline" onClick={syncNow} disabled={busy}>
          {busy ? "Queuing…" : "Sync now"}
        </Button>
      </div>
    </div>
  );
}

function formatStaleness(min: number | null): string {
  if (min === null) return "unknown";
  if (min < 1) return "fresh (just now)";
  if (min < 60) return `${Math.round(min)}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
