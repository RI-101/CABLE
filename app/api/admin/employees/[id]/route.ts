import type { NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { z } from "zod";

const EmployeeUpdateSchema = z.object({
  is_active: z.boolean().optional(),
  role: z.enum(["callcenter", "pack_manager", "field"]).optional(),
  network_id: z.string().uuid().optional(),
  full_name: z.string().min(2).max(200).optional(),
  phone: z.string().max(20).optional().or(z.literal(""))
});

/**
 * PATCH /api/admin/employees/[id]
 * Deactivate, change role, reassign network. Boss only.
 */
export const PATCH = withApi(async (req: NextRequest, { params }: { params: { id: string } }) => {
  const user = await requireApiAuth(["boss"]);
  const body = await parseJson(req, EmployeeUpdateSchema);
  const service = createServiceClient();

  const { data: target } = await service
    .from("users")
    .select("id, role")
    .eq("id", params.id)
    .maybeSingle();
  if (!target) throw new ApiError(404, "Employee not found");
  if (target.role === "boss") throw new ApiError(403, "Cannot modify boss accounts via this endpoint");

  const { error } = await service
    .from("users")
    .update({
      ...(body.is_active !== undefined ? { is_active: body.is_active } : {}),
      ...(body.role !== undefined ? { role: body.role } : {}),
      ...(body.network_id !== undefined ? { network_id: body.network_id } : {}),
      ...(body.full_name !== undefined ? { full_name: body.full_name } : {}),
      ...(body.phone !== undefined ? { phone: body.phone || null } : {})
    })
    .eq("id", params.id);
  if (error) throw new ApiError(500, "Update failed");

  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: "employee.update",
    entity_type: "user",
    entity_id: params.id,
    metadata: body,
    ip_address: info.ip,
    user_agent: info.user_agent
  });
  return ok({ ok: true });
});
