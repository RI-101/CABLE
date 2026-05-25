import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { EmployeesClient } from "./EmployeesClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Employees — ARKS" };

export default async function BossEmployeesPage() {
  await requireRole(["boss"]);
  const supabase = createClient();

  // Fetch all non-boss users with network name
  const { data: users } = await supabase
    .from("users")
    .select("id, full_name, phone, role, network_id, is_active, created_at, networks(name)")
    .neq("role", "boss")
    .order("role")
    .order("full_name");

  // Fetch all networks for the add/edit form dropdowns
  const { data: networks } = await supabase
    .from("networks")
    .select("id, name")
    .order("name");

  // Hydrate with ticket stats so boss can see productivity
  const ids = (users ?? []).map((u) => u.id);
  const { data: tickets } = ids.length
    ? await supabase
        .from("tickets")
        .select("raised_by, assigned_to, status")
        .or(`raised_by.in.(${ids.join(",")}),assigned_to.in.(${ids.join(",")})`)
    : { data: [] };

  // Aggregate payments recorded by each employee
  const { data: payments } = ids.length
    ? await supabase
        .from("payments")
        .select("recorded_by, amount")
        .in("recorded_by", ids)
    : { data: [] };

  // Count automation jobs triggered by each employee (activations)
  const { data: jobs } = ids.length
    ? await supabase
        .from("automation_jobs")
        .select("triggered_by, job_type")
        .in("triggered_by", ids)
        .eq("job_type", "activate")
    : { data: [] };

  type Stats = { raised: number; assigned: number; resolved: number; activations: number; collected: number };
  const stats: Record<string, Stats> = {};
  const emptyStat = (): Stats => ({ raised: 0, assigned: 0, resolved: 0, activations: 0, collected: 0 });

  for (const t of tickets ?? []) {
    if (t.raised_by) {
      if (!stats[t.raised_by]) stats[t.raised_by] = emptyStat();
      stats[t.raised_by]!.raised++;
    }
    if (t.assigned_to) {
      if (!stats[t.assigned_to]) stats[t.assigned_to] = emptyStat();
      stats[t.assigned_to]!.assigned++;
      if (t.status === "resolved") stats[t.assigned_to]!.resolved++;
    }
  }

  for (const j of jobs ?? []) {
    const uid = (j as { triggered_by: string }).triggered_by;
    if (uid) {
      if (!stats[uid]) stats[uid] = emptyStat();
      stats[uid]!.activations++;
    }
  }

  for (const p of payments ?? []) {
    const uid = (p as { recorded_by: string; amount: number }).recorded_by;
    const amt = Number((p as { recorded_by: string; amount: number }).amount) || 0;
    if (uid) {
      if (!stats[uid]) stats[uid] = emptyStat();
      stats[uid]!.collected += amt;
    }
  }

  const employees = (users ?? []).map((u) => ({
    id: u.id,
    full_name: u.full_name,
    phone: u.phone,
    role: u.role as "callcenter" | "pack_manager" | "field",
    network_id: u.network_id,
    network_name: (u as { networks?: { name?: string } }).networks?.name ?? null,
    is_active: u.is_active,
    created_at: u.created_at,
    stats: stats[u.id] ?? emptyStat()
  }));

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-7xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Employees</h1>
        <p className="text-sm text-text-muted mt-1">
          Add, edit, and manage your team. Employees can log in with the email and password you set here.
        </p>
      </header>

      <EmployeesClient employees={employees} networks={networks ?? []} />
    </div>
  );
}
