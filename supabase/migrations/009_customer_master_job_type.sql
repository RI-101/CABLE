-- =============================================================
-- ARKS — Migration 009: allow customer_master_sync job type
-- =============================================================

ALTER TABLE public.automation_jobs DROP CONSTRAINT IF EXISTS automation_jobs_job_type_check;
ALTER TABLE public.automation_jobs ADD CONSTRAINT automation_jobs_job_type_check
  CHECK (job_type IN (
    'activate', 'deactivate', 'plan_change', 'recharge',
    'dashboard_sync', 'subscriber_sync', 'report_fetch',
    'customer_master_sync'
  ));
