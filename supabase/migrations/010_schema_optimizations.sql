-- =============================================================
-- ARKS — Migration 010: schema optimizations per Phase-2 spec
-- Adds:
--   - customer: serial_number, hathway_customer_id, internal_cost,
--               activation_status, assigned_employee_id,
--               last_synced_at, hathway_ref_data
--   - plans: internal_cost, activation_price, profit_margin (generated col)
--   - tickets: sla_deadline, sla_breached, accepted_by, accepted_at, completed_at
--   - employee_activity_log table
--   - SLA-deadline trigger on tickets (based on type + priority)
--   - performance indexes
-- =============================================================

-- -------------------------------------------------------------
-- 1. customers: extra fields
-- -------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.customers_serial_seq;

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS serial_number BIGINT DEFAULT nextval('public.customers_serial_seq'),
  ADD COLUMN IF NOT EXISTS hathway_customer_id TEXT,
  ADD COLUMN IF NOT EXISTS internal_cost NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS activation_status TEXT
    CHECK (activation_status IS NULL OR activation_status IN (
      'pending','queued','active','failed','manual_override'
    )),
  ADD COLUMN IF NOT EXISTS assigned_employee_id UUID
    REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS hathway_ref_data JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Backfill serials for existing rows (in case any are null)
UPDATE public.customers
SET serial_number = nextval('public.customers_serial_seq')
WHERE serial_number IS NULL;

CREATE INDEX IF NOT EXISTS idx_customers_serial ON public.customers(serial_number);
CREATE INDEX IF NOT EXISTS idx_customers_hathway_cust_id ON public.customers(hathway_customer_id);
CREATE INDEX IF NOT EXISTS idx_customers_assigned_employee
  ON public.customers(assigned_employee_id) WHERE assigned_employee_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_customers_last_synced ON public.customers(last_synced_at);

-- -------------------------------------------------------------
-- 2. plans: financial fields
-- -------------------------------------------------------------
ALTER TABLE public.plans
  ADD COLUMN IF NOT EXISTS internal_cost NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS activation_price NUMERIC(10,2);

-- Profit margin as a generated column (auto-computed)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='plans' AND column_name='profit_margin'
  ) THEN
    ALTER TABLE public.plans
      ADD COLUMN profit_margin NUMERIC(10,2)
        GENERATED ALWAYS AS (
          COALESCE(activation_price, mrp_price, monthly_price, 0)
          - COALESCE(internal_cost, bc_price, 0)
        ) STORED;
  END IF;
END $$;

-- Seed sensible defaults: activation_price = mrp_price, internal_cost = bc_price
UPDATE public.plans
SET activation_price = COALESCE(activation_price, mrp_price, monthly_price)
WHERE activation_price IS NULL;
UPDATE public.plans
SET internal_cost = COALESCE(internal_cost, bc_price)
WHERE internal_cost IS NULL;

-- -------------------------------------------------------------
-- 3. tickets: SLA tracking
-- -------------------------------------------------------------
ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS sla_deadline TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sla_breached BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS accepted_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_tickets_sla_deadline
  ON public.tickets(sla_deadline)
  WHERE status IN ('open','assigned','in_progress','escalated');

-- SLA deadline trigger — sets based on type + priority on insert
CREATE OR REPLACE FUNCTION public.set_ticket_sla()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.sla_deadline IS NULL THEN
    NEW.sla_deadline := NEW.created_at + CASE
      WHEN NEW.ticket_type = 'activation' THEN INTERVAL '4 hours'
      WHEN NEW.ticket_type = 'special' THEN INTERVAL '6 hours'
      WHEN NEW.priority = 'urgent' THEN INTERVAL '4 hours'
      WHEN NEW.priority = 'high' THEN INTERVAL '12 hours'
      WHEN NEW.priority = 'low' THEN INTERVAL '48 hours'
      ELSE INTERVAL '24 hours'
    END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tickets_set_sla ON public.tickets;
CREATE TRIGGER trg_tickets_set_sla
  BEFORE INSERT ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION public.set_ticket_sla();

-- Backfill SLA for existing tickets
UPDATE public.tickets
SET sla_deadline = created_at + CASE
  WHEN ticket_type = 'activation' THEN INTERVAL '4 hours'
  WHEN ticket_type = 'special' THEN INTERVAL '6 hours'
  WHEN priority = 'urgent' THEN INTERVAL '4 hours'
  WHEN priority = 'high' THEN INTERVAL '12 hours'
  WHEN priority = 'low' THEN INTERVAL '48 hours'
  ELSE INTERVAL '24 hours'
END
WHERE sla_deadline IS NULL;

-- -------------------------------------------------------------
-- 4. employee_activity_log
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_activity_log (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id UUID,
  network_id UUID REFERENCES public.networks(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_emp_log_user_time
  ON public.employee_activity_log(user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_emp_log_action
  ON public.employee_activity_log(action, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_emp_log_network_time
  ON public.employee_activity_log(network_id, occurred_at DESC) WHERE network_id IS NOT NULL;

ALTER TABLE public.employee_activity_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS emp_log_boss_read ON public.employee_activity_log;
CREATE POLICY emp_log_boss_read ON public.employee_activity_log
  FOR SELECT USING (public.current_user_role() = 'boss');

DROP POLICY IF EXISTS emp_log_self_read ON public.employee_activity_log;
CREATE POLICY emp_log_self_read ON public.employee_activity_log
  FOR SELECT USING (user_id = auth.uid());

-- -------------------------------------------------------------
-- 5. performance indexes (extra on top of existing 41)
-- -------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_customers_name_lower
  ON public.customers(lower(full_name));
CREATE INDEX IF NOT EXISTS idx_customers_stb_lower
  ON public.customers(lower(stb_number));
CREATE INDEX IF NOT EXISTS idx_payments_recorded_by_time
  ON public.payments(recorded_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tickets_completed_at
  ON public.tickets(completed_at) WHERE completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pack_history_recorded
  ON public.pack_history(recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_network_time
  ON public.payments(network_id, created_at DESC);

-- -------------------------------------------------------------
-- 6. SLA-breach sweeper — runs every 15 min via pg_cron
-- Marks open tickets whose SLA has passed as breached.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sweep_sla_breaches()
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  affected INTEGER;
BEGIN
  UPDATE public.tickets
  SET sla_breached = TRUE
  WHERE sla_breached = FALSE
    AND status IN ('open','assigned','in_progress','escalated')
    AND sla_deadline IS NOT NULL
    AND sla_deadline < NOW();
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

DO $$ BEGIN
  PERFORM cron.unschedule(jobname) FROM cron.job WHERE jobname = 'arks-sla-sweep';
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
  PERFORM cron.schedule(
    'arks-sla-sweep', '*/15 * * * *',
    $cron$ SELECT public.sweep_sla_breaches(); $cron$
  );
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- -------------------------------------------------------------
-- 7. Daily customer master sync — runs at 03:00 UTC (08:30 IST)
-- Queues customer_master_sync per network with credentials.
-- (Daily — spec says "Sync customer data once per day".)
-- -------------------------------------------------------------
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
            jsonb_build_object('source', 'pg_cron_daily'));
    jobs := jobs + 1;
  END LOOP;
  RETURN jobs;
END;
$$;

DO $$ BEGIN
  PERFORM cron.unschedule(jobname) FROM cron.job WHERE jobname = 'arks-daily-customer-master';
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
  PERFORM cron.schedule(
    'arks-daily-customer-master', '0 3 * * *',
    $cron$ SELECT public.queue_daily_customer_master_sync(); $cron$
  );
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
