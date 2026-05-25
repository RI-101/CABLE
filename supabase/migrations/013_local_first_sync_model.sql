-- =============================================================
-- ARKS — Migration 013: local-first sync model
--
-- Per user spec:
--   "Local DB is the source of truth. Hathway is just for weekly
--    verification / tamper detection."
--
-- Changes:
--   - Remove daily report_fetch & customer_plan_sync from cron
--   - customer_master_sync → WEEKLY (Monday 03:00 UTC) for tamper verification
--   - Cancel any leftover queued report_fetch / customer_plan_sync jobs
--   - When activation ticket resolves, auto-update customer locally
--     (handled in the application layer; no DB function needed)
-- =============================================================

-- Unschedule the existing daily cron jobs for these
DO $$ BEGIN
  PERFORM cron.unschedule(jobname)
  FROM cron.job
  WHERE jobname IN ('arks-daily-customer-master', 'arks-daily-customer-plan');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- Schedule customer_master_sync WEEKLY (Mondays 03:00 UTC = 08:30 IST)
DO $$ BEGIN
  PERFORM cron.unschedule(jobname) FROM cron.job WHERE jobname = 'arks-weekly-customer-verify';
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
  PERFORM cron.schedule(
    'arks-weekly-customer-verify', '0 3 * * 1',
    $cron$ SELECT public.queue_weekly_customer_verify(); $cron$
  );
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- Queue function — weekly customer_master_sync per network
CREATE OR REPLACE FUNCTION public.queue_weekly_customer_verify()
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
    IF EXISTS (
      SELECT 1 FROM public.automation_jobs
      WHERE network_id = net.id AND job_type = 'customer_master_sync'
        AND status IN ('pending','processing','retrying')
    ) THEN CONTINUE; END IF;
    -- Skip if completed in last 6 days (weekly only)
    IF EXISTS (
      SELECT 1 FROM public.automation_jobs
      WHERE network_id = net.id AND job_type = 'customer_master_sync'
        AND status = 'completed'
        AND completed_at > NOW() - INTERVAL '6 days'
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
    VALUES (net.id, sentinel_id, 'customer_master_sync',
            jsonb_build_object('source','pg_cron_weekly_verify','mode','verify_for_tamper'));
    jobs := jobs + 1;
  END LOOP;
  RETURN jobs;
END;
$$;

-- Simplify queue_daily_syncs(): ONLY dashboard_sync (no report_fetch)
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

-- Cancel any leftover report_fetch / customer_plan_sync pending jobs
UPDATE public.automation_jobs
SET status = 'cancelled',
    error_message = 'Discontinued — Plan Expiry / Top Up / Service Status / Expired Report jobs removed per spec'
WHERE status IN ('pending','retrying','processing')
  AND job_type IN ('report_fetch','customer_plan_sync');

-- Also remove their entries from hathway_reports_catalog so the UI
-- doesn't even suggest them
UPDATE public.hathway_reports_catalog
SET scrape_priority = 99
WHERE name IN (
  'Plan Expiry Report',
  'Top Up Required Report',
  'Active/Inactive Service Status',
  'Expired Report'
);
