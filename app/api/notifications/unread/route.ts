import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

export const GET = withApi(async (_req: NextRequest) => {
  const user = await requireApiAuth(["boss", "callcenter", "pack_manager", "field"]);
  const supabase = createClient();
  const { data, error } = await supabase
    .from("user_notifications")
    .select("id, notification_type, title, body, href, ticket_id, read_at, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new ApiError(500, "Could not load notifications");
  const unread = (data ?? []).filter((n) => !n.read_at).length;
  return ok({ notifications: data ?? [], unread_count: unread });
});

export const POST = withApi(async (_req: NextRequest) => {
  // Mark all as read
  const user = await requireApiAuth(["boss", "callcenter", "pack_manager", "field"]);
  const supabase = createClient();
  await supabase
    .from("user_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .is("read_at", null);
  return ok({ ok: true });
});
