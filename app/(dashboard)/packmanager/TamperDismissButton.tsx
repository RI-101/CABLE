"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function TamperDismissButton({ tamperLogId }: { tamperLogId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function dismiss() {
    if (!notes.trim()) { setErr("Please enter a reason for dismissal"); return; }
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/tamper", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tamper_log_id: tamperLogId, action: "dismiss", notes: notes.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Dismiss
      </Button>
    );
  }

  return (
    <div className="space-y-2 min-w-[200px]">
      <Input
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Reason (e.g. manual top-up authorised by boss)"
        className="text-xs h-8"
        autoFocus
      />
      {err ? <div className="text-xs text-danger">{err}</div> : null}
      <div className="flex gap-2">
        <Button size="sm" onClick={dismiss} disabled={busy}>
          {busy ? "…" : "Confirm dismiss"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setErr(null); }}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
