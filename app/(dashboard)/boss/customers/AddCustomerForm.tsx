"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";

type Network = { id: string; name: string };

export function AddCustomerForm({ networks }: { networks: Network[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(form: FormData) {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          network_id: form.get("network_id"),
          full_name: form.get("full_name"),
          phone: form.get("phone"),
          whatsapp: form.get("whatsapp") || undefined,
          address: form.get("address"),
          area: form.get("area") || undefined,
          stb_number: form.get("stb_number"),
          vc_number: form.get("vc_number") || undefined,
          current_plan: form.get("current_plan") || undefined,
          plan_expiry: form.get("plan_expiry") || undefined,
          monthly_amount: form.get("monthly_amount")
            ? Number(form.get("monthly_amount"))
            : undefined,
          notes: form.get("notes") || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setOpen(false);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return <Button onClick={() => setOpen(true)}>+ Add customer</Button>;
  }

  return (
    <div className="bg-surface border border-border rounded-lg p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">Add customer</h3>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={busy}>
          Close
        </Button>
      </div>

      <form action={submit} className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Label>Network *</Label>
          <Select name="network_id" required defaultValue={networks[0]?.id}>
            {networks.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </Select>
        </div>
        <Field name="full_name" label="Full name *" required />
        <Field name="phone" label="Phone *" required placeholder="9876543210" />
        <Field name="whatsapp" label="WhatsApp" placeholder="Defaults to phone" />
        <Field name="stb_number" label="STB number *" required />
        <Field name="vc_number" label="VC number" />
        <Field name="current_plan" label="Current plan" placeholder="e.g. Family Pack" />
        <Field name="plan_expiry" label="Plan expiry" type="date" />
        <Field
          name="monthly_amount"
          label="Monthly amount (INR)"
          type="number"
          min="0"
          step="1"
        />
        <div className="sm:col-span-2">
          <Label>Address *</Label>
          <Textarea name="address" rows={2} required />
        </div>
        <Field name="area" label="Area / locality" />
        <div className="sm:col-span-2">
          <Label>Notes</Label>
          <Textarea name="notes" rows={2} />
        </div>

        {err ? (
          <div className="sm:col-span-2 text-sm text-danger bg-danger/10 border border-danger/30 rounded-md px-3 py-2">
            {err}
          </div>
        ) : null}

        <div className="sm:col-span-2 flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save customer"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-xs text-text-muted mb-1">{children}</div>;
}

function Field(
  props: React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string }
) {
  const { label, ...rest } = props;
  return (
    <div>
      <Label>{label}</Label>
      <Input {...rest} />
    </div>
  );
}
