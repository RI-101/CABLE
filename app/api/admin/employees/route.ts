import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { z } from "zod";

const EmployeeCreateSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(200),
  full_name: z.string().min(2).max(200),
  phone: z.string().max(20).optional().or(z.literal("")),
  role: z.enum(["callcenter", "pack_manager", "field"]),
  network_id: z.string().uuid()
});

/**
 * GET /api/admin/employees
 * Lists all non-boss users with their network + activity.
 */
export const GET = withApi(async () => {
  await requireApiAuth(["boss"]);
  const supabase = createClient();

  const { data: users, error } = await supabase
    .from("users")
    .select(
      "id, full_name, phone, role, network_id, is_active, created_at, networks(name)"
    )
    .neq("role", "boss")
    .order("role")
    .order("full_name");
  if (error) throw new ApiError(500, "Could not load employees");

  // Hydrate with ticket counts so boss can see who's productive
  const ids = (users ?? []).map((u) => u.id);
  const { data: tickets } = ids.length
    ? await supabase
        .from("tickets")
        .select("raised_by, assigned_to, status")
        .or(`raised_by.in.(${ids.join(",")}),assigned_to.in.(${ids.join(",")})`)
    : { data: [] };

  const stats: Record<string, { raised: number; assigned: number; resolved: number }> = {};
  for (const t of tickets ?? []) {
    if (t.raised_by) {
      stats[t.raised_by] = stats[t.raised_by] || { raised: 0, assigned: 0, resolved: 0 };
      stats[t.raised_by]!.raised++;
    }
    if (t.assigned_to) {
      stats[t.assigned_to] = stats[t.assigned_to] || { raised: 0, assigned: 0, resolved: 0 };
      stats[t.assigned_to]!.assigned++;
      if (t.status === "resolved") stats[t.assigned_to]!.resolved++;
    }
  }

  return ok({
    employees: (users ?? []).map((u) => ({
      ...u,
      network_name: (u as { networks?: { name?: string } }).networks?.name ?? null,
      stats: stats[u.id] ?? { raised: 0, assigned: 0, resolved: 0 }
    }))
  });
});

/**
 * POST /api/admin/employees
 * Creates a new auth.user + public.users row. Boss only.
 */
export const POST = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["boss"]);
  const body = await parseJson(req, EmployeeCreateSchema);
  const service = createServiceClient();

  // Verify network exists
  const { data: net } = await service
    .from("networks")
    .select("id, name")
    .eq("id", body.network_id)
    .maybeSingle();
  if (!net) throw new ApiError(404, "Network not found");

  // Create auth user
  const { data: created, error: cErr } = await service.auth.admin.createUser({
    email: body.email,
    password: body.password,
    email_confirm: true,
    user_metadata: { full_name: body.full_name }
  });
  if (cErr || !created.user) {
    if (cErr?.message.includes("already")) {
      throw new ApiError(409, "Email already registered");
    }
    throw new ApiError(500, `Could not create auth user: ${cErr?.message}`);
  }

  // Create profile row
  const { error: pErr } = await service.from("users").insert({
    id: created.user.id,
    full_name: body.full_name,
    phone: body.phone || null,
    role: body.role,
    network_id: body.network_id,
    is_active: true
  });

  if (pErr) {
    // Roll back the auth user if profile fails
    await service.auth.admin.deleteUser(created.user.id);
    throw new ApiError(500, `Profile insert failed: ${pErr.message}`);
  }

  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: "employee.create",
    entity_type: "user",
    entity_id: created.user.id,
    network_id: body.network_id,
    metadata: { role: body.role, email: body.email },
    ip_address: info.ip,
    user_agent: info.user_agent
  });

  return ok(
    {
      id: created.user.id,
      email: body.email,
      full_name: body.full_name,
      role: body.role,
      network: net.name
    },
    201
  );
});
