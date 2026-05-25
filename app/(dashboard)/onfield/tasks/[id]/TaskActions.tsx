"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Card, CardBody, CardHeader } from "@/components/ui/card";

const EQUIPMENT_ITEMS = [
  "STB box",
  "Remote control",
  "Power adapter",
  "Coaxial cable",
  "Set-top card",
];

export function TaskActions({
  ticketId,
  currentStatus,
  ticketType = "complaint"
}: {
  ticketId: string;
  currentStatus: string;
  ticketType?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [recovered, setRecovered] = useState<string[]>([]);

  async function call(body: Record<string, unknown>) {
    setBusy(JSON.stringify(body));
    setErr(null);
    try {
      const r = await fetch(`/api/tickets/${ticketId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Failed");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (currentStatus === "resolved") {
    return (
      <Card>
        <CardBody className="text-center text-sm text-success">
          Ticket resolved.
        </CardBody>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="text-sm font-medium">Update</h2>
      </CardHeader>
      <CardBody className="space-y-3">
        {currentStatus !== "in_progress" ? (
          <Button onClick={() => call({ status: "in_progress" })} disabled={busy !== null}>
            Mark in progress
          </Button>
        ) : null}

        {!resolving ? (
          <Button variant="success" onClick={() => setResolving(true)} disabled={busy !== null}>
            {ticketType === "disconnection" ? "Mark equipment collected" : "Mark resolved"}
          </Button>
        ) : ticketType === "disconnection" ? (
          <div className="space-y-3">
            <div className="text-sm font-medium">Equipment recovered</div>
            <div className="space-y-2">
              {EQUIPMENT_ITEMS.map((item) => (
                <label key={item} className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recovered.includes(item)}
                    onChange={(e) =>
                      setRecovered((prev) =>
                        e.target.checked ? [...prev, item] : prev.filter((i) => i !== item)
                      )
                    }
                    className="accent-accent"
                  />
                  {item}
                </label>
              ))}
            </div>
            <Textarea name="notes" rows={2} placeholder="Notes (e.g. customer was not home, left with neighbour)" />
            <div className="flex gap-2">
              <Button
                variant="success"
                disabled={busy !== null}
                onClick={() => {
                  const notesEl = document.querySelector<HTMLTextAreaElement>("[name=notes]");
                  call({ status: "resolved", resolution_notes: notesEl?.value || "Equipment collected", equipment_recovered: recovered });
                }}
              >
                {busy ? "Saving…" : "Confirm collection"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setResolving(false)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const notes = ((e.currentTarget as HTMLFormElement).notes as HTMLTextAreaElement).value;
              if (!notes.trim()) { setErr("Resolution notes required"); return; }
              call({ status: "resolved", resolution_notes: notes });
            }}
            className="space-y-2"
          >
            <Textarea name="notes" rows={3} placeholder="What did you fix? (required)" required />
            <div className="flex gap-2">
              <Button type="submit" variant="success" disabled={busy !== null}>
                {busy ? "Saving…" : "Confirm resolved"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setResolving(false)}>Cancel</Button>
            </div>
          </form>
        )}

        {err ? (
          <div className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-md px-3 py-2">
            {err}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
