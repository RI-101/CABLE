import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

export const GET = withApi(async (_req: NextRequest, { params }: { params: { id: string } }) => {
  await requireApiAuth(["boss", "callcenter", "field"]);
  const supabase = createClient();

  const { data: customer, error } = await supabase
    .from("customers")
    .select("*")
    .eq("id", params.id)
    .maybeSingle();

  if (error) {
    console.error("[customer GET]", error);
    throw new ApiError(500, "Could not load customer");
  }
  if (!customer) throw new ApiError(404, "Customer not found");

  const [payments, complaints, jobs] = await Promise.all([
    supabase
      .from("payments")
      .select("id, amount, payment_method, payment_reference, status, created_at")
      .eq("customer_id", params.id)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("complaints")
      .select("id, type, status, priority, description, created_at, resolved_at")
      .eq("customer_id", params.id)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("automation_jobs")
      .select("id, job_type, status, attempts, created_at, completed_at, error_message")
      .eq("customer_id", params.id)
      .order("created_at", { ascending: false })
      .limit(20)
  ]);

  return ok({
    customer,
    payments: payments.data ?? [],
    complaints: complaints.data ?? [],
    automation_jobs: jobs.data ?? []
  });
});
