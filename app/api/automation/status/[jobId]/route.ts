import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ApiError, ok, requireApiAuth, withApi } from "@/lib/api";

export const GET = withApi(
  async (_req: NextRequest, { params }: { params: { jobId: string } }) => {
    await requireApiAuth(["boss", "callcenter", "field"]);
    const supabase = createClient();

    const { data, error } = await supabase
      .from("automation_jobs")
      .select(
        "id, job_type, status, attempts, started_at, completed_at, error_message, proof_screenshot_url, result"
      )
      .eq("id", params.jobId)
      .maybeSingle();

    if (error) {
      console.error("[job status]", error);
      throw new ApiError(500, "Could not load job");
    }
    if (!data) throw new ApiError(404, "Job not found");

    return ok(data);
  }
);
