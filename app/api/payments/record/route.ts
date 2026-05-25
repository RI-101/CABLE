import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import { ApiError, clientInfo, ok, parseJson, requireApiAuth, withApi } from "@/lib/api";
import { PaymentRecordSchema } from "@/lib/validation";

/**
 * Record a payment and immediately queue an activation job for the
 * customer. Both rows are inserted; if the job insert fails we still
 * commit the payment but log the failure (manual retry possible).
 */
export const POST = withApi(async (req: NextRequest) => {
  const user = await requireApiAuth(["boss", "callcenter"]);
  const body = await parseJson(req, PaymentRecordSchema);
  const supabase = createClient();

  // Resolve customer + network (also validates tenant via RLS)
  const { data: customer, error: custErr } = await supabase
    .from("customers")
    .select("id, network_id, stb_number, current_plan, full_name")
    .eq("id", body.customer_id)
    .maybeSingle();

  if (custErr || !customer) throw new ApiError(404, "Customer not found");
  if (user.role !== "boss" && customer.network_id !== user.network_id) {
    throw new ApiError(403, "Customer is in another network");
  }

  const { data: payment, error: payErr } = await supabase
    .from("payments")
    .insert({
      customer_id: customer.id,
      network_id: customer.network_id,
      amount: body.amount,
      payment_method: body.payment_method,
      payment_reference: body.payment_reference ?? null,
      recorded_by: user.id,
      notes: body.notes ?? null
    })
    .select()
    .single();

  if (payErr || !payment) {
    console.error("[payment insert]", payErr);
    throw new ApiError(500, "Could not record payment");
  }

  const { data: job, error: jobErr } = await supabase
    .from("automation_jobs")
    .insert({
      network_id: customer.network_id,
      customer_id: customer.id,
      payment_id: payment.id,
      job_type: "activate",
      payload: {
        stb_number: customer.stb_number,
        plan: customer.current_plan,
        amount: body.amount,
        triggered_by: "payment"
      },
      triggered_by: user.id
    })
    .select("id")
    .single();

  if (jobErr) {
    console.error("[automation_jobs insert]", jobErr);
  }

  const info = clientInfo(req);
  await audit({
    actor_user_id: user.id,
    actor_role: user.role,
    action: "payment.record",
    entity_type: "payment",
    entity_id: payment.id,
    network_id: customer.network_id,
    metadata: {
      amount: body.amount,
      method: body.payment_method,
      customer_id: customer.id,
      job_id: job?.id ?? null
    },
    ip_address: info.ip,
    user_agent: info.user_agent
  });

  return ok({ payment_id: payment.id, job_id: job?.id ?? null }, 201);
});
