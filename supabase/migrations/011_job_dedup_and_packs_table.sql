-- =============================================================
-- ARKS — Migration 011: queue dedup + helpers
--
-- (1) Make queue_daily_syncs() and queue_daily_customer_master_sync()
--     skip insertion if a same-type job for that network is already
--     pending/processing (no more pile-ups).
-- (2) Add a helper view `v_packs_horizontal` that gives the pack-page
--     UI a clean one-row-per-pack dataset (deduped across networks).
-- =============================================================

CREATE OR REPLACE FUNCTION public.queue_daily_syncs()
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  jobs_created INTEGER := 0;
  net RECORD;
  sentinel_id UUID;
  report TEXT;
  reports_to_fetch TEXT[] := ARRAY[
    'plan_expiry','top_up_required','service_status','expired_report'
  ];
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

    -- DEDUP: only queue dashboard_sync if none pending for this network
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

    -- DEDUP per report type
    FOREACH report IN ARRAY reports_to_fetch LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.automation_jobs
        WHERE network_id = net.id AND job_type = 'report_fetch'
          AND status IN ('pending','processing','retrying')
          AND payload->>'report_type' = report
      ) THEN
        INSERT INTO public.automation_jobs (network_id, customer_id, job_type, payload)
        VALUES (net.id, sentinel_id, 'report_fetch',
                jsonb_build_object('report_type', report, 'days_lookback', 30,
                                   'days_lookahead', 30, 'source', 'pg_cron_daily'));
        jobs_created := jobs_created + 1;
      END IF;
    END LOOP;
  END LOOP;
  RETURN jobs_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.queue_daily_customer_master_sync()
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
    -- DEDUP: don't queue if already pending/processing
    IF EXISTS (
      SELECT 1 FROM public.automation_jobs
      WHERE network_id = net.id AND job_type = 'customer_master_sync'
        AND status IN ('pending','processing','retrying')
    ) THEN
      CONTINUE;
    END IF;
    -- Also skip if last successful sync was within 20 hours
    IF EXISTS (
      SELECT 1 FROM public.automation_jobs
      WHERE network_id = net.id AND job_type = 'customer_master_sync'
        AND status = 'completed'
        AND completed_at > NOW() - INTERVAL '20 hours'
    ) THEN
      CONTINUE;
    END IF;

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
            jsonb_build_object('source','pg_cron_daily'));
    jobs := jobs + 1;
  END LOOP;
  RETURN jobs;
END;
$$;

-- -------------------------------------------------------------
-- v_packs_horizontal: one row per (pack_code, payterm), deduped
-- across the three networks. Used by the new horizontal table UI.
-- -------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_packs_horizontal AS
SELECT DISTINCT ON (p.hathway_plan_code, p.payterm_days)
  p.id,
  p.hathway_plan_code,
  p.name,
  p.mrp_price,
  p.monthly_price       AS lco_price,
  p.bc_price,
  p.internal_cost,
  p.activation_price,
  p.profit_margin,
  p.sd_count,
  p.hd_count,
  p.payterm_days,
  p.type_label,
  p.broadcaster,
  p.category,
  p.is_offering,
  p.is_active,
  p.source,
  p.last_scraped_at
FROM public.plans p
WHERE p.source = 'hathway_scrape' OR p.source IS NULL
ORDER BY p.hathway_plan_code, p.payterm_days, p.last_scraped_at DESC NULLS LAST;
