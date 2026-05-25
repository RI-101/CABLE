"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { LoginSchema } from "@/lib/validation";
import { maybeQueueRefresh } from "@/lib/auto-refresh";

export type LoginState = { error: string | null };

export async function loginAction(
  _prev: LoginState,
  formData: FormData
): Promise<LoginState> {
  const parsed = LoginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password")
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const supabase = createClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error || !data.user) {
    return { error: "Invalid email or password" };
  }

  const { data: profile } = await supabase
    .from("users")
    .select("role, network_id")
    .eq("id", data.user.id)
    .maybeSingle();

  if (!profile) {
    await supabase.auth.signOut();
    return { error: "Your account is not provisioned. Contact the boss." };
  }

  // Trigger a data refresh for every login. Boss gets all networks;
  // callcenter/field only refresh their own.
  await maybeQueueRefresh({
    force: true,
    networkId: profile.role === "boss" ? undefined : (profile.network_id ?? undefined),
    source: `login_${profile.role}`,
  });

  const ROLE_HOME: Record<string, string> = {
    boss:         "/boss",
    callcenter:   "/callcenter",
    pack_manager: "/packmanager",
    field:        "/onfield",
  };
  const VALID_PREFIXES = ["/boss", "/callcenter", "/packmanager", "/onfield", "/field"];
  const raw  = (formData.get("next") as string | null) ?? "";
  const safe = VALID_PREFIXES.some((p) => raw === p || raw.startsWith(p + "/"));
  const dest = safe ? raw : (ROLE_HOME[profile.role] ?? "/");

  redirect(dest);
}

export async function logoutAction() {
  const supabase = createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
