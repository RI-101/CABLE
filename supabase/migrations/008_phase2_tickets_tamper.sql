-- =============================================================
-- ARKS — Migration 008: Phase 2 tickets + tamper + roles
--
-- Adds:
--   - pack_manager role
--   - 'cancelled' customer status
--   - installation_date + tamper_* columns on customers
--   - tickets table (unified complaint/activation/special/tamper_review)
--   - pack_history table
--   - tamper_log table
--   - user_notifications table (in-app bell)
--   - plans.is_offering flag (boss can hide packs)
--   - tamper detection function + weekly cron
-- =============================================================

-- -------------------------------------------------------------
-- 1. Roles: add pack_manager
-- -------------------------------------------------------------
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users ADD CONSTRAINT users_role_check
  CHECK (role IN ('boss', 'callcenter', 'pack_manager', 'field'));

-- -------------------------------------------------------------
-- 2. Customers: extra fields for pack tracking + tamper + cancelled status
-- -------------------------------------------------------------
ALTER TABLE public.customers DROP CONSTRAINT IF EXISTS customers_status_check;
ALTER TABLE public.customers ADD CONSTRAINT customers_status_check
  CHECK (status IN ('active', 'inactive', 'suspended', 'expired', 'cancelled'));

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS installation_date DATE,
  ADD COLUMN IF NOT EXISTS tamper_flag BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tamper_detected_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS tamper_status TEXT
    CHECK (tamper_status IS NULL OR tamper_status IN ('suspected', 'dismissed', 'confirmed')),
  ADD COLUMN IF NOT EXISTS tamper_notes TEXT,
  ADD COLUMN IF NOT EXISTS locked_for_review BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_customers_tamper ON public.customers(tamper_flag) WHERE tamper_flag = TRUE;

-- -------------------------------------------------------------
-- 3. Plans: is_offering flag — boss can hide packs from active offering
-- -------------------------------------------------------------
ALTER TABLE public.plans
  ADD COLUMN IF NOT EXISTS is_offering BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS hidden_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ;

-- -------------------------------------------------------------
-- 4. tickets — unified ticket system
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tickets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ticket_type TEXT NOT NULL
    CHECK (ticket_type IN ('complaint', 'activation', 'special', 'tamper_review')),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  network_id UUID NOT NULL REFERENCES public.networks(id) ON DELETE RESTRICT,
  raised_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'assigned', 'in_progress', 'resolved', 'escalated', 'cancelled')),
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  -- Complaint-specific
  complaint_type TEXT
    CHECK (complaint_type IS NULL OR complaint_type IN (
      'no_signal','audio_issue','channel_missing','stb_issue',
      'billing','activation_delay','other'
    )),
  description TEXT,
  screenshot_url TEXT,
  -- Activation-specific
  payment_amount NUMERIC(10,2),
  payment_method TEXT
    CHECK (payment_method IS NULL OR payment_method IN ('cash','upi','bank_transfer','other')),
  payment_reference TEXT,
  pack_id UUID REFERENCES public.plans(id) ON DELETE SET NULL,
  expected_pack_price NUMERIC(10,2),  -- what we thought the pack costs
  amount_mismatch_diff NUMERIC(10,2), -- payment_amount - expected_pack_price
  -- Override / escalation
  override_reason TEXT,
  escalated_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  -- Resolution
  resolution_notes TEXT,
  resolved_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  -- Timeline events (jsonb log of state changes)
  timeline JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Links
  automation_job_id UUID REFERENCES public.automation_jobs(id) ON DELETE SET NULL,
  parent_ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tickets_customer ON public.tickets(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tickets_network_status ON public.tickets(network_id, status);
CREATE INDEX IF NOT EXISTS idx_tickets_assigned ON public.tickets(assigned_to, status);
CREATE INDEX IF NOT EXISTS idx_tickets_type_status ON public.tickets(ticket_type, status);
CREATE INDEX IF NOT EXISTS idx_tickets_raised_by ON public.tickets(raised_by, created_at DESC);

CREATE TRIGGER trg_tickets_updated_at
  BEFORE UPDATE ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -------------------------------------------------------------
-- 5. pack_history — every pack assignment for every customer
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pack_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  network_id UUID NOT NULL REFERENCES public.networks(id) ON DELETE RESTRICT,
  pack_name TEXT,
  pack_id UUID REFERENCES public.plans(id) ON DELETE SET NULL,
  pack_price NUMERIC(10,2),
  start_date DATE,
  end_date DATE,
  status TEXT CHECK (status IS NULL OR status IN ('active','expired','cancelled','replaced')),
  source TEXT,  -- 'manual', 'activation_ticket', 'hathway_sync', 'excel_import'
  ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pack_history_customer
  ON public.pack_history(customer_id, recorded_at DESC);

-- -------------------------------------------------------------
-- 6. tamper_log — weekly tamper detection results
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tamper_log (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  network_id UUID NOT NULL REFERENCES public.networks(id) ON DELETE RESTRICT,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  detection_run_id UUID,
  hathway_status TEXT,
  arks_last_activation_at TIMESTAMPTZ,
  days_without_activation INTEGER,
  status TEXT NOT NULL DEFAULT 'suspected'
    CHECK (status IN ('suspected','dismissed','confirmed')),
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_tamper_log_customer
  ON public.tamper_log(customer_id, detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_tamper_log_status
  ON public.tamper_log(status, detected_at DESC);

-- -------------------------------------------------------------
-- 7. user_notifications — in-app bell notifications
-- (separate from the existing `notifications` table which is for outbound SMS/WhatsApp)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  href TEXT,
  ticket_id UUID REFERENCES public.tickets(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user
  ON public.user_notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_notifications_unread
  ON public.user_notifications(user_id, read_at) WHERE read_at IS NULL;

-- -------------------------------------------------------------
-- 8. RLS — tickets, pack_history, tamper_log, user_notifications
-- -------------------------------------------------------------
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pack_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tamper_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tickets_boss_all ON public.tickets;
CREATE POLICY tickets_boss_all ON public.tickets
  FOR ALL USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

DROP POLICY IF EXISTS tickets_callcenter ON public.tickets;
CREATE POLICY tickets_callcenter ON public.tickets
  FOR ALL USING (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  )
  WITH CHECK (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  );

DROP POLICY IF EXISTS tickets_pack_manager ON public.tickets;
CREATE POLICY tickets_pack_manager ON public.tickets
  FOR ALL USING (
    public.current_user_role() = 'pack_manager'
    AND (network_id = public.current_user_network() OR public.current_user_network() IS NULL)
  )
  WITH CHECK (
    public.current_user_role() = 'pack_manager'
    AND (network_id = public.current_user_network() OR public.current_user_network() IS NULL)
  );

DROP POLICY IF EXISTS tickets_field_view ON public.tickets;
CREATE POLICY tickets_field_view ON public.tickets
  FOR SELECT USING (
    public.current_user_role() = 'field'
    AND (assigned_to = auth.uid() OR network_id = public.current_user_network())
  );

DROP POLICY IF EXISTS tickets_field_update ON public.tickets;
CREATE POLICY tickets_field_update ON public.tickets
  FOR UPDATE USING (
    public.current_user_role() = 'field'
    AND assigned_to = auth.uid()
  )
  WITH CHECK (
    public.current_user_role() = 'field'
    AND assigned_to = auth.uid()
  );

DROP POLICY IF EXISTS pack_history_boss_all ON public.pack_history;
CREATE POLICY pack_history_boss_all ON public.pack_history
  FOR ALL USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

DROP POLICY IF EXISTS pack_history_network_read ON public.pack_history;
CREATE POLICY pack_history_network_read ON public.pack_history
  FOR SELECT USING (
    public.current_user_role() IN ('callcenter','pack_manager','field')
    AND network_id = public.current_user_network()
  );

DROP POLICY IF EXISTS tamper_log_boss_all ON public.tamper_log;
CREATE POLICY tamper_log_boss_all ON public.tamper_log
  FOR ALL USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

DROP POLICY IF EXISTS user_notifications_self ON public.user_notifications;
CREATE POLICY user_notifications_self ON public.user_notifications
  FOR ALL USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- -------------------------------------------------------------
-- 9. Tamper detection function (callable from worker or pg_cron)
-- Flags customers active on Hathway but no activation ticket in 30d.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_tamper_detection(p_network_id UUID, p_run_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
  flagged INTEGER := 0;
BEGIN
  WITH active_no_recent_ticket AS (
    SELECT c.id, c.network_id,
           (
             SELECT MAX(t.created_at)
             FROM public.tickets t
             WHERE t.customer_id = c.id
               AND t.ticket_type = 'activation'
               AND t.status = 'resolved'
           ) AS last_act
    FROM public.customers c
    WHERE c.status = 'active'
      AND c.network_id = p_network_id
      AND c.tamper_flag = FALSE
  ),
  to_flag AS (
    SELECT *
    FROM active_no_recent_ticket
    WHERE last_act IS NULL OR last_act < NOW() - INTERVAL '30 days'
  ),
  inserted AS (
    INSERT INTO public.tamper_log (
      customer_id, network_id, detection_run_id,
      hathway_status, arks_last_activation_at,
      days_without_activation, status
    )
    SELECT
      id, network_id, p_run_id,
      'active',
      last_act,
      CASE WHEN last_act IS NULL THEN NULL
           ELSE EXTRACT(DAY FROM (NOW() - last_act))::INTEGER END,
      'suspected'
    FROM to_flag
    RETURNING customer_id
  )
  UPDATE public.customers c
  SET tamper_flag = TRUE,
      tamper_detected_at = NOW(),
      tamper_status = 'suspected'
  FROM inserted i
  WHERE c.id = i.customer_id;

  GET DIAGNOSTICS flagged = ROW_COUNT;
  RETURN flagged;
END;
$$;

-- Weekly Monday morning tamper sweep — 09:00 IST = 03:30 UTC.
-- Queues automation jobs that the worker handles to:
--   1. (optional) pull current Hathway active list
--   2. Call run_tamper_detection() per network
-- For now, we schedule a direct pg_cron job that runs the detection
-- against ARKS state. The worker can replace this with portal-driven check.
DO $$
BEGIN
  PERFORM cron.unschedule(jobname)
  FROM cron.job
  WHERE jobname = 'arks-weekly-tamper';
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
  PERFORM cron.schedule(
    'arks-weekly-tamper',
    '30 3 * * 1',  -- 03:30 UTC Mondays = 09:00 IST
    $cron$
      DO $inner$
      DECLARE
        net RECORD;
        run_id UUID := uuid_generate_v4();
      BEGIN
        FOR net IN SELECT id FROM public.networks WHERE is_active LOOP
          PERFORM public.run_tamper_detection(net.id, run_id);
        END LOOP;
      END
      $inner$;
    $cron$
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron not available — schedule weekly tamper from Vercel Cron';
END $$;
