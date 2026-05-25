-- =============================================================
-- ARKS — Migration 014: remove plan_change, report_fetch,
--         deactivate, and customer_plan_sync job types
-- =============================================================

-- Cancel any queued or in-flight jobs of these types
UPDATE public.automation_jobs
SET
  status        = 'cancelled',
  error_message = 'job type removed from ARKS'
WHERE status IN ('pending', 'retrying', 'processing')
  AND job_type IN ('plan_change', 'report_fetch', 'deactivate', 'customer_plan_sync');
