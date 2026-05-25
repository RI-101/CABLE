-- =============================================================
-- ARKS — Migration 007: report runs table + daily auto-sync schedule
-- =============================================================

-- -------------------------------------------------------------
-- report_runs: every time a report is fetched, store metadata + rows
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.report_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  network_id UUID NOT NULL REFERENCES public.networks(id) ON DELETE RESTRICT,
  report_type TEXT NOT NULL,
  report_url TEXT NOT NULL,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'completed', 'failed', 'empty')),
  row_count INTEGER,
  headers JSONB,
  rows JSONB,
  error_message TEXT,
  proof_screenshot_url TEXT,
  triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  duration_ms INTEGER,
  job_id UUID REFERENCES public.automation_jobs(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_report_runs_network_type
  ON public.report_runs(network_id, report_type, triggered_at DESC);
CREATE INDEX IF NOT EXISTS idx_report_runs_status
  ON public.report_runs(status, triggered_at DESC);

ALTER TABLE public.report_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS report_runs_boss_all ON public.report_runs;
CREATE POLICY report_runs_boss_all ON public.report_runs
  FOR ALL
  USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

DROP POLICY IF EXISTS report_runs_cc_read ON public.report_runs;
CREATE POLICY report_runs_cc_read ON public.report_runs
  FOR SELECT
  USING (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  );

-- -------------------------------------------------------------
-- queue_daily_syncs(): inserts dashboard_sync + report_fetch jobs
-- for every active network with credentials.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.queue_daily_syncs()
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
  jobs_created INTEGER := 0;
  net RECORD;
  sentinel_id UUID;
  report TEXT;
  -- Daily report set (priority 1-2 reports that have working forms)
  reports_to_fetch TEXT[] := ARRAY[
    'plan_expiry',
    'top_up_required',
    'service_status',
    'expired_report'
  ];
BEGIN
  FOR net IN
    SELECT id, name
    FROM public.networks
    WHERE is_active = TRUE
      AND hathway_username_encrypted IS NOT NULL
      AND hathway_password_encrypted IS NOT NULL
  LOOP
    -- Find or create a sentinel customer so jobs satisfy the FK
    SELECT id INTO sentinel_id
    FROM public.customers
    WHERE network_id = net.id
    ORDER BY (full_name LIKE '[SYSTEM]%') DESC, created_at ASC
    LIMIT 1;

    IF sentinel_id IS NULL THEN
      INSERT INTO public.customers (network_id, full_name, phone, address, stb_number, status, notes)
      VALUES (
        net.id, '[SYSTEM] Sync sentinel', '0000000000', 'system',
        '__sentinel_' || substr(net.id::text, 1, 8),
        'inactive', 'Auto-created for sync jobs. Do not delete.'
      )
      RETURNING id INTO sentinel_id;
    END IF;

    -- Queue a dashboard_sync (cheap, gets wallet + active counts)
    INSERT INTO public.automation_jobs (network_id, customer_id, job_type, payload)
    VALUES (
      net.id, sentinel_id, 'dashboard_sync',
      jsonb_build_object('source', 'pg_cron_daily')
    );
    jobs_created := jobs_created + 1;

    -- Queue a report_fetch per priority report
    FOREACH report IN ARRAY reports_to_fetch
    LOOP
      INSERT INTO public.automation_jobs (network_id, customer_id, job_type, payload)
      VALUES (
        net.id, sentinel_id, 'report_fetch',
        jsonb_build_object(
          'report_type', report,
          'days_lookback', 30,
          'days_lookahead', 30,
          'source', 'pg_cron_daily'
        )
      );
      jobs_created := jobs_created + 1;
    END LOOP;
  END LOOP;

  RETURN jobs_created;
END;
$$;

-- Run daily at 02:30 (DB timezone). Free-tier Supabase is UTC by default,
-- so 02:30 UTC = 08:00 IST — fine for a morning refresh.
-- Remove any prior schedule with this name (idempotent).
DO $$
BEGIN
  PERFORM cron.unschedule(jobname)
  FROM cron.job
  WHERE jobname = 'arks-daily-sync';
EXCEPTION WHEN OTHERS THEN
  -- pg_cron may not be available; ignore
  NULL;
END $$;

DO $$
BEGIN
  PERFORM cron.schedule(
    'arks-daily-sync',
    '30 2 * * *',
    $cron$ SELECT public.queue_daily_syncs(); $cron$
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron not available — schedule daily sync from Vercel Cron instead';
END $$;
