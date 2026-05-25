"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";

export function TicketResolveForm({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"resolve" | "escalate" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function submit(action: "resolve" | "escalate", notes: string) {
    setBusy(action);
    setErr(null);
    try {
      const res = await fetch(`/api/tickets/${ticketId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: action === "resolve" ? "resolved" : "escalated",
          resolution_notes: notes
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const notes = (fd.get("notes") as string) || "";
        const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("data-action") as
          | "resolve"
          | "escalate";
        if (action) submit(action, notes);
      }}
      className="space-y-3"
    >
      <div>
        <label className="text-xs text-text-muted block mb-1">Resolution notes</label>
        <Textarea
          name="notes"
          rows={3}
          placeholder="Verified with customer over phone. Correct plan is X, customer paid for 90 days."
          required
        />
      </div>
      {err ? (
        <div className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-md px-3 py-2">
          {err}
        </div>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" data-action="resolve" variant="success" disabled={busy !== null}>
          {busy === "resolve" ? "Resolving…" : "Mark resolved — activates customer"}
        </Button>
        <Button type="submit" data-action="escalate" variant="danger" disabled={busy !== null}>
          {busy === "escalate" ? "Escalating…" : "Escalate to boss"}
        </Button>
      </div>
    </form>
  );
}
