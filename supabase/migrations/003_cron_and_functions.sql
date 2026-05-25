-- =============================================================
-- ARKS — Scheduled functions and triggers
-- Requires pg_cron. Enable in Supabase: Database → Extensions → pg_cron
-- =============================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;

-- -------------------------------------------------------------
-- check_expiry()
-- Queues deactivation jobs for any customer whose plan has expired,
-- then flips their status. Idempotent within a 1-hour window.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_expiry()
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
  jobs_created INTEGER;
BEGIN
  WITH new_jobs AS (
    INSERT INTO public.automation_jobs (network_id, customer_id, job_type, payload)
    SELECT
      c.network_id,
      c.id,
      'deactivate',
      jsonb_build_object('stb_number', c.stb_number, 'reason', 'plan_expired')
    FROM public.customers c
    WHERE c.plan_expiry < CURRENT_DATE
      AND c.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM public.automation_jobs aj
        WHERE aj.customer_id = c.id
          AND aj.job_type = 'deactivate'
          AND aj.status IN ('pending', 'processing', 'retrying')
          AND aj.created_at > NOW() - INTERVAL '1 hour'
      )
    RETURNING 1
  )
  SELECT COUNT(*) INTO jobs_created FROM new_jobs;

  UPDATE public.customers
  SET status = 'expired', updated_at = NOW()
  WHERE plan_expiry < CURRENT_DATE
    AND status = 'active';

  RETURN jobs_created;
END;
$$;

-- -------------------------------------------------------------
-- set_complaint_sla()
-- BEFORE INSERT on complaints: set sla_deadline based on priority.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_complaint_sla()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.sla_deadline IS NULL THEN
    NEW.sla_deadline := NOW() + CASE NEW.priority
      WHEN 'urgent' THEN INTERVAL '4 hours'
      WHEN 'high'   THEN INTERVAL '12 hours'
      WHEN 'low'    THEN INTERVAL '48 hours'
      ELSE               INTERVAL '24 hours'
    END;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_complaints_set_sla
  BEFORE INSERT ON public.complaints
  FOR EACH ROW EXECUTE FUNCTION public.set_complaint_sla();

-- -------------------------------------------------------------
-- escalate_overdue_complaints()
-- Bumps priority on complaints whose SLA has passed.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.escalate_overdue_complaints()
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
  affected INTEGER;
BEGIN
  WITH updated AS (
    UPDATE public.complaints
    SET status = 'escalated', updated_at = NOW()
    WHERE status IN ('open', 'assigned', 'in_progress')
      AND sla_deadline < NOW()
      AND status <> 'escalated'
    RETURNING 1
  )
  SELECT COUNT(*) INTO affected FROM updated;
  RETURN affected;
END;
$$;

-- -------------------------------------------------------------
-- pg_cron schedules
-- -------------------------------------------------------------
-- Daily 1 AM IST = 19:30 UTC previous day; using 01:00 local DB time.
-- Adjust if your Supabase project is in UTC and you need IST schedule.
SELECT cron.schedule(
  'arks-check-expiry',
  '0 1 * * *',
  $$ SELECT public.check_expiry(); $$
);

SELECT cron.schedule(
  'arks-escalate-overdue',
  '*/15 * * * *',
  $$ SELECT public.escalate_overdue_complaints(); $$
);

-- Note: expiry-reminder WhatsApp dispatch is handled by Next.js cron
-- (Vercel Cron route) rather than pg_cron because it needs Twilio.
