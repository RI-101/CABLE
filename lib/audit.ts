import { createServiceClient } from "@/lib/supabase/service";
import type { Role } from "@/lib/auth";

/**
 * Audit log writer. Uses the service-role client so it works regardless
 * of the calling user's RLS scope. Failures are logged but never thrown —
 * audit failure must not break the actual operation.
 */
export async function audit(params: {
  actor_user_id: string;
  actor_role: Role | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  network_id?: string | null;
  metadata?: Record<string, unknown>;
  ip_address?: string | null;
  user_agent?: string | null;
}) {
  try {
    const supabase = createServiceClient();
    await supabase.from("audit_log").insert({
      actor_user_id: params.actor_user_id,
      actor_role: params.actor_role,
      action: params.action,
      entity_type: params.entity_type,
      entity_id: params.entity_id ?? null,
      network_id: params.network_id ?? null,
      metadata: params.metadata ?? {},
      ip_address: params.ip_address ?? null,
      user_agent: params.user_agent ?? null
    });
  } catch (err) {
    console.error("[audit] write failed", err);
  }
}
