import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { TicketCreateSchema } from "@/lib/validation";
import { appendTimelineEvent, notify, pickOnFieldAssignee, findPackManagers } from "@/lib/tickets";

const AMOUNT_TOLERANCE = 5; // ₹5 tolerance for activation amount match

/**
 * POST /api/tickets — Raise a ticket.
 *
 * type=complaint: Auto-assigned to an On Field employee in the network.
 * type=activation: Auto-queues an automation job if payment_amount matches
 *                  pack price within ±₹5. Otherwise creates a 'special'
 *                  ticket parented to this one and notifies Pack Manager.
 * type=special:   Routed to Pack Manager.
 */
export const POST = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["callcenter", "boss", "pack_manager", "field"]);
  const body = await parseJson(req, TicketCreateSchema);
  const supabase = createClient();
  const service = createServiceClient();

  const { data: customer, error: cErr } = await supabase
    .from("customers")
    .select("id, network_id, full_name, monthly_amount, current_plan")
    .eq("id", body.customer_id)
    .maybeSingle();
  if (cErr || !customer) throw new ApiError(404, "Customer not found");
  if (user.role !== "boss" && customer.network_id !== user.network_id) {
    throw new ApiError(403, "Customer in another network");
  }

  // Check if automation is enabled for this network
  const { data: network } = await supabase
    .from("networks")
    .select("automation_enabled")
    .eq("id", customer.network_id)
    .maybeSingle();
  const automationEnabled = network?.automation_enabled !== false;

  let expectedPrice: number | null = null;
  let mismatchDiff: number | null = null;
  let willEscalateToPackManager = false;

  // Activation tickets: verify amount against pack price
  if (body.ticket_type === "activation") {
    if (!body.payment_amount || !body.payment_method) {
      throw new ApiError(400, "Activation tickets require payment_amount and payment_method");
    }
    if (body.pack_id) {
      const { data: pack } = await supabase
        .from("plans")
        .select("monthly_price, mrp_price, name")
        .eq("id", body.pack_id)
        .maybeSingle();
      expectedPrice = pack ? Number(pack.mrp_price ?? pack.monthly_price ?? 0) : null;
    } else if (customer.monthly_amount != null) {
      expectedPrice = Number(customer.monthly_amount);
    }
    if (expectedPrice != null) {
      mismatchDiff = body.payment_amount - expectedPrice;
      // Within tolerance → create activation ticket and queue job
      if (Math.abs(mismatchDiff) > AMOUNT_TOLERANCE && !body.override_reason) {
        willEscalateToPackManager = true;
      }
    }
  }

  // Insert the ticket
  const ticketRow: Record<string, unknown> = {
    ticket_type: body.ticket_type,
    customer_id: customer.id,
    network_id: customer.network_id,
    raised_by: user.id,
    status: "open",
    priority: body.priority,
    complaint_type: body.complaint_type ?? null,
    description: body.description ?? null,
    screenshot_url: body.screenshot_url || null,
    payment_amount: body.payment_amount ?? null,
    payment_method: body.payment_method ?? null,
    payment_reference: body.payment_reference ?? null,
    pack_id: body.pack_id ?? null,
    expected_pack_price: expectedPrice,
    amount_mismatch_diff: mismatchDiff,
    override_reason: body.override_reason ?? null,
    timeline: [
      {
        at: new Date().toISOString(),
        actor_id: user.id,
        actor_role: user.role,
        action: "raised",
        details: {
          type: body.ticket_type,
          ...(body.complaint_type ? { complaint_type: body.complaint_type } : {}),
          ...(body.payment_amount ? { amount: body.payment_amount, expected: expectedPrice } : {})
        }
      }
    ]
  };

  const { data: ticket, error: tErr } = await supabase
    .from("tickets")
    .insert(ticketRow)
    .select()
    .single();
  if (tErr || !ticket) {
    console.error("[tickets POST]", tErr);
    throw new ApiError(500, "Could not create ticket");
  }

  // Route by type
  if (body.ticket_type === "complaint") {
    const assignee = await pickOnFieldAssignee(customer.network_id);
    if (assignee) {
      await service
        .from("tickets")
        .update({ assigned_to: assignee, status: "assigned" })
        .eq("id", ticket.id);
      await appendTimelineEvent(ticket.id, {
        actor_id: user.id,
        actor_role: user.role,
        action: "auto_assigned",
        details: { assignee_id: assignee }
      });
      await notify({
        user_ids: [assignee],
        type: "ticket_assigned",
        title: "New complaint assigned",
        body: `${customer.full_name} · ${body.complaint_type ?? "complaint"}`,
        href: `/onfield/tasks/${ticket.id}`,
        ticket_id: ticket.id
      });
    }
  } else if (body.ticket_type === "activation") {
    // Track underpayment as outstanding balance on the customer
    if (mismatchDiff !== null && mismatchDiff < 0 && body.override_reason) {
      const shortfall = Math.abs(mismatchDiff);
      const { data: cust } = await service
        .from("customers")
        .select("outstanding_balance")
        .eq("id", customer.id)
        .maybeSingle();
      const newBalance = Number(cust?.outstanding_balance ?? 0) + shortfall;
      await service.from("customers").update({ outstanding_balance: newBalance }).eq("id", customer.id);
    }

    if (!automationEnabled || willEscalateToPackManager) {
      // Route to pack manager when: automation is OFF, OR amount mismatch
      // Create a special ticket linked to this activation
      const { data: special } = await service
        .from("tickets")
        .insert({
          ticket_type: "special",
          customer_id: customer.id,
          network_id: customer.network_id,
          raised_by: user.id,
          status: "open",
          priority: "high",
          parent_ticket_id: ticket.id,
          payment_amount: body.payment_amount,
          payment_method: body.payment_method,
          payment_reference: body.payment_reference,
          pack_id: body.pack_id ?? null,
          expected_pack_price: expectedPrice,
          amount_mismatch_diff: mismatchDiff,
          description: !automationEnabled
            ? `Automation OFF — manual activation needed. Paid ₹${body.payment_amount}${expectedPrice ? ` (expected ₹${expectedPrice})` : ""}.`
            : `Amount mismatch: paid ₹${body.payment_amount} vs expected ₹${expectedPrice} (diff ₹${mismatchDiff})`,
          timeline: [
            {
              at: new Date().toISOString(),
              actor_id: user.id,
              actor_role: user.role,
              action: "auto_created_from_mismatch",
              details: { parent_ticket: ticket.id }
            }
          ]
        })
        .select()
        .single();

      // Mark the parent activation as escalated
      await service.from("tickets").update({ status: "escalated" }).eq("id", ticket.id);
      await appendTimelineEvent(ticket.id, {
        actor_id: user.id,
        actor_role: user.role,
        action: "escalated_to_pack_manager",
        details: {
          special_ticket_id: special?.id,
          mismatch_diff: mismatchDiff,
          reason: !automationEnabled ? "automation_disabled" : "amount_mismatch"
        }
      });

      // Notify pack managers
      const pms = await findPackManagers(customer.network_id);
      if (pms.length > 0 && special) {
        await notify({
          user_ids: pms,
          type: "special_ticket_raised",
          title: !automationEnabled
            ? "Manual activation needed — agent is OFF"
            : "Amount mismatch — needs review",
          body: !automationEnabled
            ? `${customer.full_name}: paid ₹${body.payment_amount} — activate manually on Hathway`
            : `${customer.full_name}: paid ₹${body.payment_amount} vs expected ₹${expectedPrice}`,
          href: `/packmanager/tickets/${special.id}`,
          ticket_id: special.id
        });
      }
    } else {
      // Amounts match (or override given) — queue the automation job
      const { data: job } = await service
        .from("automation_jobs")
        .insert({
          network_id: customer.network_id,
          customer_id: customer.id,
          job_type: "activate",
          payload: {
            stb_number: null, // will be looked up by worker via subscriber_boxes
            plan: body.pack_id ?? null,
            amount: body.payment_amount,
            triggered_by: "ticket",
            ticket_id: ticket.id
          },
          triggered_by: user.id
        })
        .select("id")
        .single();
      if (job) {
        await service
          .from("tickets")
          .update({ status: "in_progress", automation_job_id: job.id })
          .eq("id", ticket.id);
        await appendTimelineEvent(ticket.id, {
          actor_id: user.id,
          actor_role: user.role,
          action: "automation_queued",
          details: { job_id: job.id }
        });
      }

      // Also record a payment
      await service.from("payments").insert({
        customer_id: customer.id,
        network_id: customer.network_id,
        amount: body.payment_amount,
        payment_method: body.payment_method,
        payment_reference: body.payment_reference ?? null,
        recorded_by: user.id,
        notes: `Activation ticket ${ticket.id}`
      });
    }
  } else if (body.ticket_type === "special") {
    const pms = await findPackManagers(customer.network_id);
    if (pms.length > 0) {
      await notify({
        user_ids: pms,
        type: "special_ticket_raised",
        title: "Special ticket",
        body: `${customer.full_name}`,
        href: `/packmanager/tickets/${ticket.id}`,
        ticket_id: ticket.id
      });
    }
  } else if (body.ticket_type === "disconnection") {
    // Assign to a field employee for physical STB recovery
    const assignee = await pickOnFieldAssignee(customer.network_id);
    if (assignee) {
      await service.from("tickets").update({ assigned_to: assignee, status: "assigned" }).eq("id", ticket.id);
      await appendTimelineEvent(ticket.id, {
        actor_id: user.id, actor_role: user.role,
        action: "auto_assigned",
        details: { assignee_id: assignee }
      });
      await notify({
        user_ids: [assignee],
        type: "ticket_assigned",
        title: "Disconnection — recover STB",
        body: `${customer.full_name} · ${body.description ?? ""}`,
        href: `/onfield/tasks/${ticket.id}`,
        ticket_id: ticket.id
      });
    }
  }

  // Audit
  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: `ticket.${body.ticket_type}.create`,
    entity_type: "ticket",
    entity_id: ticket.id,
    network_id: customer.network_id,
    metadata: { customer_id: customer.id, mismatch_diff: mismatchDiff },
    ip_address: info.ip,
    user_agent: info.user_agent
  });

  const escalated = willEscalateToPackManager || !automationEnabled;
  return ok({
    ticket_id: ticket.id,
    escalated,
    escalation_reason: !automationEnabled ? "automation_disabled" : willEscalateToPackManager ? "amount_mismatch" : null
  }, 201);
});

/**
 * GET /api/tickets — list tickets visible to the caller.
 */
export const GET = withApi(async (req: NextRequest) => {
  await requireApiAuth(["boss", "callcenter", "pack_manager", "field"]);
  const supabase = createClient();
  const url = req.nextUrl;
  const type = url.searchParams.get("type");
  const status = url.searchParams.get("status");
  const customer_id = url.searchParams.get("customer_id");
  const assigned_to = url.searchParams.get("assigned_to");
  const network_id = url.searchParams.get("network_id");
  const limit = Math.min(Number(url.searchParams.get("limit") ?? "100"), 500);

  let q = supabase
    .from("tickets")
    .select(
      `id, ticket_type, status, priority, customer_id, network_id, raised_by, assigned_to,
       complaint_type, description, payment_amount, payment_method, expected_pack_price,
       amount_mismatch_diff, resolution_notes, created_at, updated_at, resolved_at,
       automation_job_id, parent_ticket_id, timeline,
       customers(full_name, phone, stb_number, address, area),
       networks(name)`
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (type) q = q.eq("ticket_type", type);
  if (status) q = q.eq("status", status);
  if (customer_id) q = q.eq("customer_id", customer_id);
  if (assigned_to) q = q.eq("assigned_to", assigned_to);
  if (network_id) q = q.eq("network_id", network_id);

  const { data, error } = await q;
  if (error) {
    console.error("[tickets GET]", error);
    throw new ApiError(500, "Could not load tickets");
  }
  return ok({ tickets: data ?? [] });
});
