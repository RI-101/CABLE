"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function AutomationToggle({
  networkId,
  enabled
}: {
  networkId: string;
  enabled: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [optimistic, setOptimistic] = useState(enabled);

  async function toggle() {
    const next = !optimistic;
    setOptimistic(next);
    setBusy(true);
    try {
      const res = await fetch(`/api/networks/${networkId}/automation`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next })
      });
      if (!res.ok) {
        setOptimistic(!next);
      } else {
        router.refresh();
      }
    } catch {
      setOptimistic(!next);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center justify-between py-2">
      <div>
        <div className="text-sm font-medium">Automation agent</div>
        <div className="text-xs text-text-muted mt-0.5">
          {optimistic
            ? "ON — activation tickets queue to the Python worker"
            : "OFF — activation tickets route to Pack Manager instead"}
        </div>
      </div>
      <button
        onClick={toggle}
        disabled={busy}
        aria-label={optimistic ? "Disable automation" : "Enable automation"}
        className={[
          "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent",
          "transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
          "disabled:opacity-50 disabled:cursor-not-allowed",
          optimistic ? "bg-success" : "bg-border"
        ].join(" ")}
      >
        <span
          className={[
            "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm",
            "ring-0 transition-transform duration-200",
            optimistic ? "translate-x-5" : "translate-x-0"
          ].join(" ")}
        />
      </button>
    </div>
  );
}
