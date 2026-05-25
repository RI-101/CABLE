"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";

type Action = null | "payment" | "complaint" | "deactivate";

export function CustomerActions({
  customerId,
  status,
  role
}: {
  customerId: string;
  status: string;
  role: "boss" | "callcenter" | "pack_manager" | "field";
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Action>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const canManage = role === "boss" || role === "callcenter";

  async function call(url: string, body: unknown) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function recordPayment(form: FormData) {
    try {
      const result = await call("/api/payments/record", {
        customer_id: customerId,
        amount: Number(form.get("amount")),
        payment_method: form.get("payment_method"),
        payment_reference: (form.get("payment_reference") as string) || undefined,
        notes: (form.get("notes") as string) || undefined
      });
      setMsg({
        kind: "ok",
        text: `Payment recorded · activation queued (job ${result.job_id?.slice(0, 8) ?? "—"})`
      });
      setOpen(null);
      router.refresh();
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    }
  }

  async function fileComplaint(form: FormData) {
    try {
      await call("/api/complaints", {
        customer_id: customerId,
        type: form.get("type"),
        description: form.get("description"),
        priority: form.get("priority")
      });
      setMsg({ kind: "ok", text: "Complaint filed" });
      setOpen(null);
      router.refresh();
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    }
  }

  async function deactivate(form: FormData) {
    try {
      await call("/api/automation/deactivate", {
        customer_id: customerId,
        reason: (form.get("reason") as string) || "manual"
      });
      setMsg({ kind: "ok", text: "Deactivation queued" });
      setOpen(null);
      router.refresh();
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    }
  }

  async function activate() {
    try {
      await call("/api/automation/activate", { customer_id: customerId });
      setMsg({ kind: "ok", text: "Activation queued" });
      router.refresh();
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    }
  }

  if (!canManage) {
    return <p className="text-sm text-text-muted">Field role: view only.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setOpen("payment")} disabled={busy}>
          Record payment
        </Button>
        <Button variant="outline" onClick={() => setOpen("complaint")} disabled={busy}>
          File complaint
        </Button>
        {status === "active" ? (
          <Button variant="danger" onClick={() => setOpen("deactivate")} disabled={busy}>
            Deactivate
          </Button>
        ) : (
          <Button variant="success" onClick={activate} disabled={busy}>
            Activate
          </Button>
        )}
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

      {open === "payment" ? (
        <form
          action={recordPayment}
          className="bg-surface-2 border border-border rounded-md p-4 space-y-3"
        >
          <div className="font-medium text-sm">Record payment</div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-text-muted block mb-1">Amount (INR)</label>
              <Input name="amount" type="number" min="1" step="1" required />
            </div>
            <div>
              <label className="text-xs text-text-muted block mb-1">Method</label>
              <Select name="payment_method" defaultValue="upi" required>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank transfer</option>
                <option value="other">Other</option>
              </Select>
            </div>
          </div>
          <div>
            <label className="text-xs text-text-muted block mb-1">Reference (optional)</label>
            <Input name="payment_reference" placeholder="UPI txn ID, cheque #" />
          </div>
          <div>
            <label className="text-xs text-text-muted block mb-1">Notes (optional)</label>
            <Textarea name="notes" rows={2} />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save & activate"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {open === "complaint" ? (
        <form
          action={fileComplaint}
          className="bg-surface-2 border border-border rounded-md p-4 space-y-3"
        >
          <div className="font-medium text-sm">File complaint</div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-text-muted block mb-1">Type</label>
              <Select name="type" defaultValue="no_signal" required>
                <option value="no_signal">No signal</option>
                <option value="audio_issue">Audio issue</option>
                <option value="channel_missing">Channel missing</option>
                <option value="stb_issue">STB hardware</option>
                <option value="billing">Billing</option>
                <option value="activation_delay">Activation delay</option>
                <option value="other">Other</option>
              </Select>
            </div>
            <div>
              <label className="text-xs text-text-muted block mb-1">Priority</label>
              <Select name="priority" defaultValue="normal">
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </Select>
            </div>
          </div>
          <div>
            <label className="text-xs text-text-muted block mb-1">Description</label>
            <Textarea name="description" rows={3} required />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Filing…" : "File complaint"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {open === "deactivate" ? (
        <form
          action={deactivate}
          className="bg-surface-2 border border-border rounded-md p-4 space-y-3"
        >
          <div className="font-medium text-sm">Deactivate customer</div>
          <p className="text-xs text-text-muted">
            Queues a deactivation job on the Hathway portal.
          </p>
          <div>
            <label className="text-xs text-text-muted block mb-1">Reason</label>
            <Input name="reason" placeholder="non-payment, requested, etc." required />
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="danger" disabled={busy}>
              {busy ? "Queuing…" : "Queue deactivation"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
