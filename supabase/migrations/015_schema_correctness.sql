-- =============================================================
-- ARKS — Migration 015: schema correctness fixes
-- =============================================================

-- 1. Remove old job type rows no longer supported
DELETE FROM public.automation_jobs
WHERE job_type IN ('customer_plan_sync', 'report_fetch', 'plan_change', 'deactivate');

-- 2. Cancel stale pending/retrying jobs so they re-queue cleanly
UPDATE public.automation_jobs
SET status = 'cancelled', error_message = 'cancelled by migration 015 — will re-queue'
WHERE status IN ('pending', 'retrying', 'processing')
  AND job_type IN ('dashboard_sync', 'customer_master_sync');

-- 3. Make customer_id nullable FIRST (before we try to null sentinel refs)
ALTER TABLE public.automation_jobs
  ALTER COLUMN customer_id DROP NOT NULL;

-- 4. Null out FK references to sentinel customers
UPDATE public.automation_jobs
SET customer_id = NULL
WHERE customer_id IN (
  SELECT id FROM public.customers
  WHERE stb_number LIKE '__sentinel_%'
    AND full_name = '[SYSTEM] Sync sentinel'
);

-- 5. Now safe to delete sentinels
DELETE FROM public.customers
WHERE stb_number LIKE '__sentinel_%'
  AND full_name = '[SYSTEM] Sync sentinel';

-- 6. Fix job_type CHECK
ALTER TABLE public.automation_jobs
  DROP CONSTRAINT IF EXISTS automation_jobs_job_type_check;

ALTER TABLE public.automation_jobs
  ADD CONSTRAINT automation_jobs_job_type_check
  CHECK (job_type IN ('activate', 'recharge', 'dashboard_sync', 'customer_master_sync'));

-- 7. Enforce customer_id required for non-sync jobs
ALTER TABLE public.automation_jobs
  DROP CONSTRAINT IF EXISTS automation_jobs_customer_required;

ALTER TABLE public.automation_jobs
  ADD CONSTRAINT automation_jobs_customer_required CHECK (
    job_type IN ('dashboard_sync', 'customer_master_sync')
    OR customer_id IS NOT NULL
  );
