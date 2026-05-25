"use client";

import { useEffect, useState } from "react";

/**
 * Live countdown for a ticket's SLA deadline.
 *
 * Color rules per Phase-2 spec:
 *   green:  > 12h remaining  (under-12h-old in green)
 *   amber:  12-24h zone / SLA passing soon
 *   red:    over 24h or past SLA deadline
 *
 * Refreshes once per second to feel "live".
 */
export function SlaTimer({
  deadline,
  createdAt,
  resolvedAt
}: {
  deadline: string | null;
  createdAt: string;
  resolvedAt?: string | null;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (resolvedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [resolvedAt]);

  if (resolvedAt) {
    const createdMs = new Date(createdAt).getTime();
    const resolvedMs = new Date(resolvedAt).getTime();
    const elapsedMs = resolvedMs - createdMs;
    return (
      <span className="text-xs font-mono text-success">
        resolved in {formatDuration(elapsedMs)}
      </span>
    );
  }

  const created = new Date(createdAt).getTime();
  const elapsedMs = now - created;
  const slaMs = deadline ? new Date(deadline).getTime() - now : null;

  let tone = "text-success";
  let label = formatDuration(elapsedMs);
  if (slaMs !== null) {
    if (slaMs < 0) {
      tone = "text-danger";
      label = `breached ${formatDuration(-slaMs)} ago`;
    } else if (slaMs < 60 * 60 * 1000) {
      tone = "text-warning";
      label = `${formatDuration(slaMs)} left`;
    } else if (elapsedMs > 24 * 60 * 60 * 1000) {
      tone = "text-danger";
      label = `${formatDuration(elapsedMs)} old`;
    } else if (elapsedMs > 12 * 60 * 60 * 1000) {
      tone = "text-warning";
      label = `${formatDuration(elapsedMs)} old`;
    } else {
      label = `${formatDuration(elapsedMs)} old`;
    }
  } else {
    if (elapsedMs > 24 * 60 * 60 * 1000) tone = "text-danger";
    else if (elapsedMs > 12 * 60 * 60 * 1000) tone = "text-warning";
  }

  return (
    <span className={`text-xs font-mono ${tone}`} title={`SLA: ${deadline ?? "—"}`}>
      {label}
    </span>
  );
}

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  if (h < 24) return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
  const d = Math.floor(h / 24);
  const remH = h % 24;
  return remH > 0 ? `${d}d ${remH}h` : `${d}d`;
}
