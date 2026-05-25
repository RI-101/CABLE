"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function ReportsClient() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function refresh() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/cron/sync-all", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Failed");
      setMsg(`Queued ${d.jobs_queued} jobs`);
      setTimeout(() => router.refresh(), 4000);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {msg ? <span className="text-xs text-text-muted">{msg}</span> : null}
      <Button onClick={refresh} disabled={busy} size="sm">
        {busy ? "Refreshing…" : "Refresh from Hathway"}
      </Button>
    </div>
  );
}
