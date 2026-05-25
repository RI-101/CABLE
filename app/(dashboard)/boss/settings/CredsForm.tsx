"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CredsForm({ networkId, hasCreds }: { networkId: string; hasCreds: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(!hasCreds);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  async function submit(form: FormData) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/networks/credentials", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          network_id: networkId,
          hathway_username: form.get("hathway_username"),
          hathway_password: form.get("hathway_password")
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMsg({ kind: "ok", text: "Credentials saved (encrypted)" });
      setEditing(false);
      router.refresh();
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <div className="flex items-center justify-between">
        <p className="text-sm text-text-muted">
          Hathway portal credentials are stored encrypted. To update, click below.
        </p>
        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
          Update
        </Button>
      </div>
    );
  }

  return (
    <form action={submit} className="space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs text-text-muted block mb-1">Hathway username</label>
          <Input name="hathway_username" autoComplete="off" required />
        </div>
        <div>
          <label className="text-xs text-text-muted block mb-1">Hathway password</label>
          <Input name="hathway_password" type="password" autoComplete="new-password" required />
        </div>
      </div>
      {msg ? (
        <div
          className={`text-sm px-3 py-2 rounded-md border ${
            msg.kind === "ok"
              ? "text-success border-success/30 bg-success/10"
              : "text-danger border-danger/30 bg-danger/10"
          }`}
        >
          {msg.text}
        </div>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save (encrypted)"}
        </Button>
        {hasCreds ? (
          <Button type="button" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
