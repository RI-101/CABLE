import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { ComplaintResolveSchema } from "@/lib/validation";

export const PATCH = withApi(
  async (req: NextRequest, { params }: { params: { id: string } }) => {
    const user = await requireApiAuth(["boss", "callcenter", "field"]);
    const body = await parseJson(req, ComplaintResolveSchema);
    const supabase = createClient();

    const { data: complaint, error } = await supabase
      .from("complaints")
      .update({
        status: "resolved",
        resolution_notes: body.resolution_notes,
        resolved_at: new Date().toISOString()
      })
      .eq("id", params.id)
      .select()
      .single();

    if (error || !complaint) {
      console.error("[complaint resolve]", error);
      throw new ApiError(500, "Could not resolve complaint");
    }

    const info = clientInfo(req);
    await audit({
      actor_user_id: user.id,
      actor_role: user.role,
      action: "complaint.resolve",
      entity_type: "complaint",
      entity_id: complaint.id,
      network_id: complaint.network_id,
      metadata: { resolution_notes: body.resolution_notes },
      ip_address: info.ip,
      user_agent: info.user_agent
    });

    return ok({ complaint });
  }
);
