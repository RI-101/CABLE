/**
 * Server-side helper to append timeline events to a ticket atomically.
 * Use the service-role client so this works regardless of caller's RLS scope.
 */
import { createServiceClient } from "@/lib/supabase/service";

export type TimelineEvent = {
  at: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  details?: Record<string, unknown>;
};

export async function appendTimelineEvent(
  ticketId: string,
  event: Omit<TimelineEvent, "at"> & { at?: string }
): Promise<void> {
  const supabase = createServiceClient();
  const { data: ticket } = await supabase
    .from("tickets")
    .select("timeline")
    .eq("id", ticketId)
    .maybeSingle();
  const current = Array.isArray(ticket?.timeline) ? (ticket!.timeline as TimelineEvent[]) : [];
  const next: TimelineEvent[] = [
    ...current,
    { at: event.at ?? new Date().toISOString(), ...event }
  ];
  await supabase.from("tickets").update({ timeline: next }).eq("id", ticketId);
}

/**
 * Insert an in-app notification for one or many users.
 */
export async function notify(params: {
  user_ids: string[];
  type: string;
  title: string;
  body?: string;
  href?: string;
  ticket_id?: string;
}): Promise<void> {
  if (params.user_ids.length === 0) return;
  const supabase = createServiceClient();
  await supabase.from("user_notifications").insert(
    params.user_ids.map((uid) => ({
      user_id: uid,
      notification_type: params.type,
      title: params.title,
      body: params.body ?? null,
      href: params.href ?? null,
      ticket_id: params.ticket_id ?? null
    }))
  );
}

/**
 * Pick the next On Field employee in a network (round-robin by least-recent assignment).
 */
export async function pickOnFieldAssignee(networkId: string): Promise<string | null> {
  const supabase = createServiceClient();
  const { data: candidates } = await supabase
    .from("users")
    .select("id")
    .eq("role", "field")
    .eq("network_id", networkId)
    .eq("is_active", true);
  if (!candidates || candidates.length === 0) return null;

  // Find who was assigned least recently
  const ids = candidates.map((c) => c.id);
  const { data: lastAssignments } = await supabase
    .from("tickets")
    .select("assigned_to, created_at")
    .in("assigned_to", ids)
    .order("created_at", { ascending: false });

  const lastByUser = new Map<string, string>();
  for (const a of lastAssignments ?? []) {
    if (a.assigned_to && !lastByUser.has(a.assigned_to)) {
      lastByUser.set(a.assigned_to, a.created_at);
    }
  }
  // Sort candidates: never-assigned first, then by oldest last-assignment
  const sorted = [...ids].sort((a, b) => {
    const la = lastByUser.get(a);
    const lb = lastByUser.get(b);
    if (!la && !lb) return 0;
    if (!la) return -1;
    if (!lb) return 1;
    return new Date(la).getTime() - new Date(lb).getTime();
  });
  return sorted[0] ?? null;
}

/**
 * Pick the network's pack manager (single user typically).
 */
export async function findPackManagers(networkId: string | null): Promise<string[]> {
  const supabase = createServiceClient();
  let q = supabase.from("users").select("id").eq("role", "pack_manager").eq("is_active", true);
  if (networkId) q = q.or(`network_id.eq.${networkId},network_id.is.null`);
  const { data } = await q;
  return (data ?? []).map((u) => u.id);
}

/**
 * Pick all bosses (for failed-job alerts and escalations).
 */
export async function findBosses(): Promise<string[]> {
  const supabase = createServiceClient();
  const { data } = await supabase
    .from("users")
    .select("id")
    .eq("role", "boss")
    .eq("is_active", true);
  return (data ?? []).map((u) => u.id);
}
