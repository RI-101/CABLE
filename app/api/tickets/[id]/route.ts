import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { ApiError, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { TicketUpdateSchema } from "@/lib/validation";
import { appendTimelineEvent, notify } from "@/lib/tickets";
import { applyActivationLocally } from "@/lib/customer-lifecycle";

export const GET = withApi(async (_req: NextRequest, { params }: { params: { id: string } }) => {
  await requireApiAuth(["boss", "callcenter", "pack_manager", "field"]);
  const supabase = createClient();
  const { data, error } = await supabase
    .from("tickets")
    .select(
      `*,
       customers(id, full_name, phone, address, area, stb_number, current_plan, monthly_amount, plan_expiry),
       networks(id, name),
       plans(id, name, monthly_price, mrp_price)`
    )
    .eq("id", params.id)
    .maybeSingle();
  if (error) throw new ApiError(500, "Could not load ticket");
  if (!data) throw new ApiError(404, "Ticket not found");
  return ok({ ticket: data });
});

export const PATCH = withApi(async (req: NextRequest, { params }: { params: { id: string } }) => {
  const user = await requireApiAuth(["boss", "callcenter", "pack_manager", "field"]);
  const body = await parseJson(req, TicketUpdateSchema);
  const supabase = createClient();
  const service = createServiceClient();

  const { data: ticket, error: getErr } = await supabase
    .from("tickets")
    .select("id, ticket_type, status, network_id, customer_id, parent_ticket_id, payment_amount, payment_method, payment_reference, pack_id")
    .eq("id", params.id)
    .maybeSingle();
  if (getErr || !ticket) throw new ApiError(404, "Ticket not found");

  // Field employees can only update tickets assigned to them
  if (user.role === "field") {
    const { data: t } = await supabase
      .from("tickets")
      .select("assigned_to")
      .eq("id", params.id)
      .maybeSingle();
    if (t?.assigned_to !== user.id) throw new ApiError(403, "Not your ticket");
  }

  const updates: Record<string, unknown> = {};
  if (body.status !== undefined) updates.status = body.status;
  if (body.assigned_to !== undefined) updates.assigned_to = body.assigned_to;
  if (body.resolution_notes !== undefined) updates.resolution_notes = body.resolution_notes;
  if (body.override_reason !== undefined) updates.override_reason = body.override_reason;
  if (body.equipment_recovered !== undefined) updates.equipment_recovered = body.equipment_recovered;
  if (body.status === "resolved") {
    updates.resolved_at = new Date().toISOString();
    updates.resolved_by = user.id;
  }

  const { error: updErr } = await service.from("tickets").update(updates).eq("id", params.id);
  if (updErr) throw new ApiError(500, "Could not update ticket");

  await appendTimelineEvent(params.id, {
    actor_id: user.id,
    actor_role: user.role,
    action: body.status ? `status_${body.status}` : "update",
    details: { ...body }
  });

  // Notify ticket raiser on status change
  if (body.status) {
    const { data: raised } = await supabase
      .from("tickets")
      .select("raised_by")
      .eq("id", params.id)
      .maybeSingle();
    if (raised?.raised_by && raised.raised_by !== user.id) {
      await notify({
        user_ids: [raised.raised_by],
        type: "ticket_status_changed",
        title: "Ticket update",
        body: `Status: ${body.status}`,
        href: `/tickets/${params.id}`,
        ticket_id: params.id
      });
    }
  }

  // LOCAL-FIRST: When an activation ticket is resolved, update the
  // customer record LOCALLY with new status + start/end dates.
  if (ticket.ticket_type === "activation" && body.status === "resolved") {
    const applied = await applyActivationLocally({
      customer_id: ticket.customer_id,
      pack_id: ticket.pack_id,
      ticket_id: params.id,
      actor_id: user.id
    });
    await appendTimelineEvent(params.id, {
      actor_id: user.id,
      actor_role: user.role,
      action: "customer_activated_locally",
      details: {
        status: applied.new_status,
        start_date: applied.start_date,
        end_date: applied.end_date,
        pack: applied.pack_name
      }
    });
  }

  // When a special ticket is resolved by pack manager → also activate
  // the parent activation ticket locally.
  if (
    ticket.ticket_type === "special" &&
    body.status === "resolved" &&
    ticket.parent_ticket_id
  ) {
    const { data: parent } = await service
      .from("tickets")
      .select("id, payment_amount, payment_method, pack_id, customer_id, network_id")
      .eq("id", ticket.parent_ticket_id)
      .maybeSingle();
    if (parent) {
      const applied = await applyActivationLocally({
        customer_id: parent.customer_id,
        pack_id: parent.pack_id,
        ticket_id: parent.id,
        actor_id: user.id
      });
      await service
        .from("tickets")
        .update({ status: "resolved", resolved_at: new Date().toISOString(), resolved_by: user.id })
        .eq("id", parent.id);
      await appendTimelineEvent(parent.id, {
        actor_id: user.id,
        actor_role: user.role,
        action: "resumed_after_special_resolved",
        details: {
          special_ticket_id: params.id,
          start_date: applied.start_date,
          end_date: applied.end_date,
          pack: applied.pack_name
        }
      });
    }
  }

  return ok({ ok: true });
});
