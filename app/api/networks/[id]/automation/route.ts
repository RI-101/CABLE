import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { z } from "zod";

const Schema = z.object({ enabled: z.boolean() });

/**
 * PATCH /api/networks/[id]/automation
 * Toggle automation_enabled on a network. Boss-only.
 */
export const PATCH = withApi(
  async (req: NextRequest, { params }: { params: { id: string } }) => {
    const user = await requireApiAuth(["boss"]);
    const body = await parseJson(req, Schema);
    const supabase = createClient();

    const { data: network } = await supabase
      .from("networks")
      .select("id, name")
      .eq("id", params.id)
      .maybeSingle();
    if (!network) throw new ApiError(404, "Network not found");

    const { error } = await supabase
      .from("networks")
      .update({ automation_enabled: body.enabled })
      .eq("id", params.id);
    if (error) throw new ApiError(500, "Could not update network");

    const info = clientInfo(req);
    await audit({
      actor_user_id: user.id,
      actor_role:    user.role,
      action:        body.enabled ? "network.automation.enabled" : "network.automation.disabled",
      entity_type:   "network",
      entity_id:     network.id,
      network_id:    network.id,
      metadata:      { automation_enabled: body.enabled },
      ip_address:    info.ip,
      user_agent:    info.user_agent,
    });

    return ok({ network_id: params.id, automation_enabled: body.enabled });
  }
);
