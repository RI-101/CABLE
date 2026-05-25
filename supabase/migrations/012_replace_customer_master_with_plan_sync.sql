-- =============================================================
-- ARKS — Migration 012: simplify sync schedule per spec
--
-- User request:
--   - Remove ALL report_fetch jobs (Plan Expiry / Top Up / Service /
--     Expired as separate fetches)
--   - Remove customer_master_sync entirely
--   - Use Plan Expiry Report as the customer-data source (it has
--     start/end dates, which Customer Master Summary doesn't)
--
-- Result: daily syncs queue ONLY:
--   - dashboard_sync × N networks (cheap, fast)
--   - customer_plan_sync × N networks (the Plan Expiry data pull)
-- =============================================================

-- Allow the new job type
ALTER TABLE public.automation_jobs DROP CONSTRAINT IF EXISTS automation_jobs_job_type_check;
ALTER TABLE public.automation_jobs ADD CONSTRAINT automation_jobs_job_type_check
  CHECK (job_type IN (
    'activate','deactivate','plan_change','recharge',
    'dashboard_sync','subscriber_sync','report_fetch',
    'customer_master_sync','customer_plan_sync'
  ));

-- Replace queue_daily_syncs(): only dashboard_sync, no report_fetch
CREATE OR REPLACE FUNCTION public.queue_daily_syncs()
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  jobs_created INTEGER := 0;
  net RECORD;
  sentinel_id UUID;
BEGIN
  FOR net IN
    SELECT id, name FROM public.networks
    WHERE is_active = TRUE
      AND hathway_username_encrypted IS NOT NULL
      AND hathway_password_encrypted IS NOT NULL
  LOOP
    SELECT id INTO sentinel_id FROM public.customers
    WHERE network_id = net.id ORDER BY (full_name LIKE '[SYSTEM]%') DESC, created_at LIMIT 1;
    IF sentinel_id IS NULL THEN
      INSERT INTO public.customers (network_id, full_name, phone, address, stb_number, status, notes)
      VALUES (net.id, '[SYSTEM] Sync sentinel', '0000000000', 'system',
              '__sentinel_' || substr(net.id::text, 1, 8), 'inactive', 'Auto-created')
      RETURNING id INTO sentinel_id;
    END IF;

    -- Only dashboard_sync — dedup-protected
    IF NOT EXISTS (
      SELECT 1 FROM public.automation_jobs
      WHERE network_id = net.id AND job_type = 'dashboard_sync'
        AND status IN ('pending','processing','retrying')
    ) THEN
      INSERT INTO public.automation_jobs (network_id, customer_id, job_type, payload)
      VALUES (net.id, sentinel_id, 'dashboard_sync',
              jsonb_build_object('source','pg_cron_daily'));
      jobs_created := jobs_created + 1;
    END IF;
  END LOOP;
  RETURN jobs_created;
END;
$$;

-- Replace queue_daily_customer_master_sync(): now queues customer_plan_sync instead
CREATE OR REPLACE FUNCTION public.queue_daily_customer_plan_sync()
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  jobs INTEGER := 0;
  net RECORD;
  sentinel_id UUID;
BEGIN
  FOR net IN
    SELECT id FROM public.networks
    WHERE is_active = TRUE
      AND hathway_username_encrypted IS NOT NULL
      AND hathway_password_encrypted IS NOT NULL
  LOOP
    -- Skip if pending/processing already
    IF EXISTS (
      SELECT 1 FROM public.automation_jobs
      WHERE network_id = net.id AND job_type = 'customer_plan_sync'
        AND status IN ('pending','processing','retrying')
    ) THEN CONTINUE; END IF;
    -- Skip if completed in last 20h
    IF EXISTS (
      SELECT 1 FROM public.automation_jobs
      WHERE network_id = net.id AND job_type = 'customer_plan_sync'
        AND status = 'completed'
        AND completed_at > NOW() - INTERVAL '20 hours'
    ) THEN CONTINUE; END IF;

    SELECT id INTO sentinel_id FROM public.customers
    WHERE network_id = net.id ORDER BY created_at LIMIT 1;
    IF sentinel_id IS NULL THEN
      INSERT INTO public.customers (network_id, full_name, phone, address, stb_number, status, notes)
      VALUES (net.id, '[SYSTEM] Sync sentinel', '0000000000', 'system',
              '__sentinel_' || substr(net.id::text, 1, 8), 'inactive', 'Auto-created')
      RETURNING id INTO sentinel_id;
    END IF;

    INSERT INTO public.automation_jobs (network_id, customer_id, job_type, payload)
    VALUES (net.id, sentinel_id, 'customer_plan_sync',
            jsonb_build_object('source','pg_cron_daily'));
    jobs := jobs + 1;
  END LOOP;
  RETURN jobs;
END;
$$;

-- Drop the old customer-master cron and add the new plan-sync cron at same time
DO $$ BEGIN
  PERFORM cron.unschedule(jobname) FROM cron.job WHERE jobname = 'arks-daily-customer-master';
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
  PERFORM cron.unschedule(jobname) FROM cron.job WHERE jobname = 'arks-daily-customer-plan';
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
  PERFORM cron.schedule(
    'arks-daily-customer-plan', '0 3 * * *',
    $cron$ SELECT public.queue_daily_customer_plan_sync(); $cron$
  );
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- Cancel any existing pending report_fetch + customer_master_sync jobs
UPDATE public.automation_jobs
SET status = 'cancelled', error_message = 'Discontinued — replaced by customer_plan_sync'
WHERE status IN ('pending','retrying')
  AND job_type IN ('report_fetch','customer_master_sync');
