import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "boss" | "callcenter" | "pack_manager" | "field";

export const ROLE_LABELS: Record<Role, string> = {
  boss: "Boss",
  callcenter: "Call Centre",
  pack_manager: "Pack Manager",
  field: "On Field"
};

export interface SessionUser {
  id: string;
  email: string | null;
  full_name: string;
  role: Role;
  network_id: string | null;
}

/**
 * Returns the authenticated user with their app role + network, or null.
 * Joins auth.users → public.users on every call (no caching) so role
 * changes take effect immediately.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const supabase = createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: profile, error } = await supabase
    .from("users")
    .select("id, full_name, role, network_id")
    .eq("id", user.id)
    .maybeSingle();

  if (error || !profile) return null;

  return {
    id: profile.id,
    email: user.email ?? null,
    full_name: profile.full_name,
    role: profile.role as Role,
    network_id: profile.network_id
  };
}

/**
 * Server-side guard for page components and Server Actions.
 * Redirects to /login if unauthenticated, /unauthorized if wrong role.
 */
export async function requireRole(allowed: Role[]): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!allowed.includes(user.role)) redirect("/unauthorized");
  return user;
}

export function roleHome(role: Role): string {
  switch (role) {
    case "boss":
      return "/boss";
    case "callcenter":
      return "/callcenter";
    case "pack_manager":
      return "/packmanager";
    case "field":
      return "/onfield";
  }
}
