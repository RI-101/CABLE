"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function SyncButton({
  networkId,
  networkName
}: {
  networkId: string;
  networkName: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  async function sync() {
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch(`/api/networks/${networkId}/sync`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setStatus({
        kind: "ok",
        text: `Queued for ${networkName} (job ${data.job_id?.slice(0, 8)})`
      });
      // Refresh after a short delay to show updated metrics if worker is running
      setTimeout(() => router.refresh(), 3000);
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="outline" onClick={sync} disabled={busy}>
        {busy ? "Queuing…" : "Sync now"}
      </Button>
      {status ? (
        <span
          className={`text-xs ${
            status.kind === "ok" ? "text-success" : "text-danger"
          }`}
        >
          {status.text}
        </span>
      ) : null}
    </div>
  );
}
