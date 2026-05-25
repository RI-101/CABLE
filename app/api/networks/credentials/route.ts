import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import { encrypt, isEncrypted } from "@/lib/encryption";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { NetworkCredsUpdateSchema } from "@/lib/validation";

/**
 * PUT — boss-only. Encrypts and stores Hathway credentials for a network.
 * GET — boss-only. Returns `{ network_id, has_credentials }` for each network;
 *       never returns the actual plaintext or the encrypted blob.
 */

export const GET = withApi(async () => {
  await requireApiAuth(["boss"]);
  const supabase = createClient();
  const { data, error } = await supabase
    .from("networks")
    .select("id, name, hathway_account_id, hathway_username_encrypted, hathway_password_encrypted")
    .order("name");

  if (error) {
    console.error("[networks GET]", error);
    throw new ApiError(500, "Could not load networks");
  }

  return ok({
    networks: (data ?? []).map((n) => ({
      id: n.id,
      name: n.name,
      hathway_account_id: n.hathway_account_id,
      has_credentials:
        isEncrypted(n.hathway_username_encrypted) && isEncrypted(n.hathway_password_encrypted)
    }))
  });
});

export const PUT = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["boss"]);
  const body = await parseJson(req, NetworkCredsUpdateSchema);

  const username_encrypted = encrypt(body.hathway_username);
  const password_encrypted = encrypt(body.hathway_password);

  const supabase = createClient();
  const { error } = await supabase
    .from("networks")
    .update({
      hathway_username_encrypted: username_encrypted,
      hathway_password_encrypted: password_encrypted
    })
    .eq("id", body.network_id);

  if (error) {
    console.error("[networks PUT]", error);
    throw new ApiError(500, "Could not save credentials");
  }

  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: "network.credentials.update",
    entity_type: "network",
    entity_id: body.network_id,
    network_id: body.network_id,
    metadata: {},
    ip_address: info.ip,
    user_agent: info.user_agent
  });

  return ok({ ok: true });
});
