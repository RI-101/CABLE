"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";

type Employee = {
  id: string;
  full_name: string;
  phone: string | null;
  role: "callcenter" | "pack_manager" | "field";
  network_id: string | null;
  network_name: string | null;
  is_active: boolean;
  created_at: string;
  stats: { raised: number; assigned: number; resolved: number; activations: number; collected: number };
};

const ROLE_LABELS: Record<string, string> = {
  callcenter: "Call Centre",
  pack_manager: "Pack Manager",
  field: "On Field"
};

export function EmployeesClient({
  employees,
  networks
}: {
  employees: Employee[];
  networks: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [creating, setCreating] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<string>("");
  const [networkFilter, setNetworkFilter] = useState<string>("");
  const [showInactive, setShowInactive] = useState(false);

  const filtered = employees.filter((e) => {
    if (roleFilter && e.role !== roleFilter) return false;
    if (networkFilter && e.network_id !== networkFilter) return false;
    if (!showInactive && !e.is_active) return false;
    return true;
  });

  async function createEmployee(form: FormData) {
    setCreating(true);
    setErr(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/admin/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: form.get("email"),
          password: form.get("password"),
          full_name: form.get("full_name"),
          phone: form.get("phone") || undefined,
          role: form.get("role"),
          network_id: form.get("network_id")
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setSuccess(`Created ${data.full_name} · ${ROLE_LABELS[data.role]} · ${data.network}`);
      setAddOpen(false);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function saveEdit(form: FormData) {
    if (!editing) return;
    setUpdating(true);
    setErr(null);
    setSuccess(null);
    try {
      const role = form.get("role") as string;
      const network_id = form.get("network_id") as string;
      const full_name = form.get("full_name") as string;
      const phone = (form.get("phone") as string) || "";
      const is_active = form.get("is_active") === "on";

      const changes: Record<string, unknown> = {};
      if (role !== editing.role) changes.role = role;
      if (network_id !== editing.network_id) changes.network_id = network_id;
      if (full_name.trim() !== editing.full_name) changes.full_name = full_name.trim();
      if (phone !== (editing.phone ?? "")) changes.phone = phone;
      if (is_active !== editing.is_active) changes.is_active = is_active;

      if (Object.keys(changes).length === 0) {
        setEditing(null);
        return;
      }

      const res = await fetch(`/api/admin/employees/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setSuccess(`${editing.full_name} updated · ${Object.keys(changes).join(", ")}`);
      setEditing(null);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setUpdating(false);
    }
  }

  async function quickToggleActive(emp: Employee) {
    if (!confirm(`${emp.is_active ? "Disable" : "Reactivate"} ${emp.full_name}?`)) return;
    try {
      const r = await fetch(`/api/admin/employees/${emp.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !emp.is_active })
      });
      if (!r.ok) {
        const d = await r.json();
        setErr(d.error || "Failed");
        return;
      }
      setSuccess(`${emp.full_name} ${emp.is_active ? "disabled" : "reactivated"}`);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  // Aggregate counts for the role pills
  const counts = {
    all: employees.length,
    active: employees.filter((e) => e.is_active).length,
    callcenter: employees.filter((e) => e.role === "callcenter").length,
    pack_manager: employees.filter((e) => e.role === "pack_manager").length,
    field: employees.filter((e) => e.role === "field").length
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="text-xs text-text-muted">
          Total {counts.all} · {counts.active} active · {counts.callcenter} Call Centre ·{" "}
          {counts.pack_manager} Pack Manager · {counts.field} On Field
        </div>
        <Button onClick={() => { setAddOpen(true); setErr(null); setSuccess(null); }}>
          + Add employee
        </Button>
      </div>

      {success ? (
        <div className="text-sm text-success bg-success/10 border border-success/30 rounded-md px-3 py-2">
          {success}
        </div>
      ) : null}
      {err ? (
        <div className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-md px-3 py-2">
          {err}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 items-center">
        <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="max-w-xs">
          <option value="">All roles</option>
          <option value="callcenter">Call Centre</option>
          <option value="pack_manager">Pack Manager</option>
          <option value="field">On Field</option>
        </Select>
        <Select value={networkFilter} onChange={(e) => setNetworkFilter(e.target.value)} className="max-w-xs">
          <option value="">All networks</option>
          {networks.map((n) => (
            <option key={n.id} value={n.id}>{n.name}</option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="rounded"
          />
          Show disabled
        </label>
        <span className="text-xs text-text-muted ml-auto">{filtered.length} shown</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs uppercase tracking-wider text-text-muted bg-surface-2">
            <tr>
              <th className="text-left px-4 py-3 font-medium">Name</th>
              <th className="text-left px-4 py-3 font-medium">Role</th>
              <th className="text-left px-4 py-3 font-medium">Network</th>
              <th className="text-left px-4 py-3 font-medium">Phone</th>
              <th className="text-left px-4 py-3 font-medium">Raised</th>
              <th className="text-left px-4 py-3 font-medium">Assigned</th>
              <th className="text-left px-4 py-3 font-medium">Resolved</th>
              <th className="text-left px-4 py-3 font-medium">Activations</th>
              <th className="text-left px-4 py-3 font-medium">Collected</th>
              <th className="text-left px-4 py-3 font-medium">Status</th>
              <th className="text-left px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={11} className="px-5 py-10 text-center text-text-muted">
                  {employees.length === 0
                    ? "No employees yet. Click 'Add employee' above to create one."
                    : "No employees match the current filters."}
                </td>
              </tr>
            ) : (
              filtered.map((e) => (
                <tr key={e.id} className={`hover:bg-surface-2 ${!e.is_active ? "opacity-60" : ""}`}>
                  <td className="px-4 py-3">{e.full_name}</td>
                  <td className="px-4 py-3">
                    <Badge tone={e.role === "callcenter" ? "accent" : e.role === "pack_manager" ? "warning" : "default"}>
                      {ROLE_LABELS[e.role]}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-xs text-text-muted">{e.network_name ?? "—"}</td>
                  <td className="px-4 py-3 font-mono text-xs">{e.phone ?? "—"}</td>
                  <td className="px-4 py-3 font-mono">{e.stats.raised}</td>
                  <td className="px-4 py-3 font-mono">{e.stats.assigned}</td>
                  <td className="px-4 py-3 font-mono">{e.stats.resolved}</td>
                  <td className="px-4 py-3 font-mono">{e.stats.activations}</td>
                  <td className="px-4 py-3 font-mono text-xs">{formatCurrency(e.stats.collected)}</td>
                  <td className="px-4 py-3">
                    {e.is_active ? (
                      <Badge tone="success">active</Badge>
                    ) : (
                      <Badge tone="danger">disabled</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <button
                        onClick={() => { setEditing(e); setErr(null); setSuccess(null); }}
                        className="text-xs text-accent hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => quickToggleActive(e)}
                        className={`text-xs hover:underline ${e.is_active ? "text-danger" : "text-success"}`}
                      >
                        {e.is_active ? "Disable" : "Reactivate"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {addOpen ? (
        <Modal title="Add new employee" onClose={() => setAddOpen(false)}>
          <form action={createEmployee} className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field name="full_name" label="Full name" required />
              <Field name="phone" label="Phone (optional)" />
            </div>
            <Field name="email" label="Login email" type="email" required />
            <Field
              name="password"
              label="Password (≥8 chars — share with employee)"
              type="text"
              minLength={8}
              required
            />
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <Label>Role</Label>
                <Select name="role" defaultValue="callcenter" required>
                  <option value="callcenter">Call Centre</option>
                  <option value="pack_manager">Pack Manager</option>
                  <option value="field">On Field</option>
                </Select>
              </div>
              <div>
                <Label>Network</Label>
                <Select name="network_id" required defaultValue={networks[0]?.id}>
                  {networks.map((n) => (
                    <option key={n.id} value={n.id}>{n.name}</option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <Button type="button" variant="ghost" onClick={() => setAddOpen(false)} disabled={creating}>
                Cancel
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? "Creating…" : "Create employee"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {editing ? (
        <Modal title={`Edit ${editing.full_name}`} onClose={() => setEditing(null)}>
          <form action={saveEdit} className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field name="full_name" label="Full name" defaultValue={editing.full_name} required />
              <Field name="phone" label="Phone" defaultValue={editing.phone ?? ""} />
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <Label>Role</Label>
                <Select name="role" defaultValue={editing.role} required>
                  <option value="callcenter">Call Centre</option>
                  <option value="pack_manager">Pack Manager</option>
                  <option value="field">On Field</option>
                </Select>
              </div>
              <div>
                <Label>Network</Label>
                <Select name="network_id" defaultValue={editing.network_id ?? ""} required>
                  {networks.map((n) => (
                    <option key={n.id} value={n.id}>{n.name}</option>
                  ))}
                </Select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                name="is_active"
                defaultChecked={editing.is_active}
                className="rounded"
              />
              Active (can log in)
            </label>
            <div className="text-xs text-text-muted bg-bg border border-border rounded-md p-2">
              Changing role/network applies immediately. Login email cannot be changed
              here — to change it, disable this account and create a new one.
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)} disabled={updating}>
                Cancel
              </Button>
              <Button type="submit" disabled={updating}>
                {updating ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}

function Modal({
  title,
  onClose,
  children
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="bg-surface border border-border rounded-lg w-full max-w-lg">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <h2 className="font-medium">{title}</h2>
          <button onClick={onClose} className="text-text-muted hover:text-text">✕</button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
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

function Label({ children }: { children: React.ReactNode }) {
  return <label className="text-xs text-text-muted block mb-1">{children}</label>;
}
