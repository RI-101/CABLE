"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

/**
 * Boss-only: dismiss or confirm a suspected tamper alert.
 * Calls POST /api/tamper, then refreshes the page.
 */
export function TamperDismissButton({
  tamperLogId,
  currentStatus
}: {
  tamperLogId: string;
  currentStatus: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"dismiss" | "confirm" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (currentStatus === "dismissed") {
    return (
      <span className="text-xs text-text-muted italic">
        ✓ Dismissed — marked as a legitimate direct recharge
      </span>
    );
  }
  if (currentStatus === "confirmed") {
    return (
      <span className="text-xs text-danger italic">
        ✕ Confirmed — unauthorised recharge, record is locked
      </span>
    );
  }

  async function act(action: "dismiss" | "confirm") {
    setBusy(action);
    setError(null);
    try {
      const res = await fetch("/api/tamper", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tamper_log_id: tamperLogId, action })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");
      setDone(action === "dismiss" ? "dismissed" : "confirmed");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (done) {
    return (
      <span className="text-xs text-text-muted italic">
        {done === "dismissed" ? "✓ Dismissed" : "✕ Confirmed tamper — record locked"}
      </span>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2 flex-wrap">
        <Button
          size="sm"
          variant="outline"
          onClick={() => act("dismiss")}
          disabled={busy !== null}
          className="border-success text-success hover:bg-success/10"
        >
          {busy === "dismiss" ? "Saving…" : "✓ I recharged this directly — dismiss"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => act("confirm")}
          disabled={busy !== null}
          className="border-danger text-danger hover:bg-danger/10"
        >
          {busy === "confirm" ? "Saving…" : "✕ Not authorised by me — flag it"}
        </Button>
      </div>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </div>
  );
}
