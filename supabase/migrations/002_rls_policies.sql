-- =============================================================
-- ARKS — Row Level Security policies
-- Strategy: boss sees all; callcenter/field scoped to network_id.
-- Service role (Python worker, server-side admin tasks) bypasses RLS.
-- =============================================================

ALTER TABLE public.networks         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_jobs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log        ENABLE ROW LEVEL SECURITY;

-- -------------------------------------------------------------
-- Helper: current_user_role()
-- SECURITY DEFINER so it can read public.users without recursion.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.users WHERE id = auth.uid()
$$;

CREATE OR REPLACE FUNCTION public.current_user_network()
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT network_id FROM public.users WHERE id = auth.uid()
$$;

-- -------------------------------------------------------------
-- networks
-- Boss: full. Others: read own network only.
-- Encrypted credential columns intentionally readable so the worker
-- (service role) can decrypt; never returned to client by API routes.
-- -------------------------------------------------------------
CREATE POLICY networks_boss_all ON public.networks
  FOR ALL
  USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

CREATE POLICY networks_own_read ON public.networks
  FOR SELECT
  USING (id = public.current_user_network());

-- -------------------------------------------------------------
-- users
-- Boss: all. Self: read own row.
-- -------------------------------------------------------------
CREATE POLICY users_boss_all ON public.users
  FOR ALL
  USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

CREATE POLICY users_self_read ON public.users
  FOR SELECT
  USING (id = auth.uid());

-- -------------------------------------------------------------
-- customers
-- Boss: all. CC/Field: own network.
-- -------------------------------------------------------------
CREATE POLICY customers_boss_all ON public.customers
  FOR ALL
  USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

CREATE POLICY customers_network_read ON public.customers
  FOR SELECT
  USING (
    public.current_user_role() IN ('callcenter', 'field')
    AND network_id = public.current_user_network()
  );

CREATE POLICY customers_callcenter_write ON public.customers
  FOR INSERT
  WITH CHECK (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  );

CREATE POLICY customers_callcenter_update ON public.customers
  FOR UPDATE
  USING (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  )
  WITH CHECK (network_id = public.current_user_network());

-- -------------------------------------------------------------
-- payments
-- Boss: all. CC: own network. Field: read only.
-- -------------------------------------------------------------
CREATE POLICY payments_boss_all ON public.payments
  FOR ALL
  USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

CREATE POLICY payments_cc_all ON public.payments
  FOR ALL
  USING (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  )
  WITH CHECK (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  );

CREATE POLICY payments_field_read ON public.payments
  FOR SELECT
  USING (
    public.current_user_role() = 'field'
    AND network_id = public.current_user_network()
  );

-- -------------------------------------------------------------
-- automation_jobs
-- Boss: all. CC: own network. Field: read assigned customer's jobs.
-- -------------------------------------------------------------
CREATE POLICY automation_jobs_boss_all ON public.automation_jobs
  FOR ALL
  USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

CREATE POLICY automation_jobs_cc_all ON public.automation_jobs
  FOR ALL
  USING (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  )
  WITH CHECK (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  );

CREATE POLICY automation_jobs_field_read ON public.automation_jobs
  FOR SELECT
  USING (
    public.current_user_role() = 'field'
    AND network_id = public.current_user_network()
  );

-- -------------------------------------------------------------
-- complaints
-- Boss: all. CC: own network. Field: assigned to them OR own network read.
-- -------------------------------------------------------------
CREATE POLICY complaints_boss_all ON public.complaints
  FOR ALL
  USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

CREATE POLICY complaints_cc_all ON public.complaints
  FOR ALL
  USING (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  )
  WITH CHECK (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  );

CREATE POLICY complaints_field_read ON public.complaints
  FOR SELECT
  USING (
    public.current_user_role() = 'field'
    AND network_id = public.current_user_network()
  );

CREATE POLICY complaints_field_update_assigned ON public.complaints
  FOR UPDATE
  USING (
    public.current_user_role() = 'field'
    AND assigned_to = auth.uid()
  )
  WITH CHECK (assigned_to = auth.uid());

-- -------------------------------------------------------------
-- notifications
-- Boss: all. CC: own network customers.
-- -------------------------------------------------------------
CREATE POLICY notifications_boss_all ON public.notifications
  FOR ALL
  USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

CREATE POLICY notifications_cc_read ON public.notifications
  FOR SELECT
  USING (
    public.current_user_role() = 'callcenter'
    AND EXISTS (
      SELECT 1 FROM public.customers c
      WHERE c.id = notifications.customer_id
      AND c.network_id = public.current_user_network()
    )
  );

-- -------------------------------------------------------------
-- audit_log
-- Boss read-only.
-- -------------------------------------------------------------
CREATE POLICY audit_log_boss_read ON public.audit_log
  FOR SELECT
  USING (public.current_user_role() = 'boss');
