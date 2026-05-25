-- =============================================================
-- ARKS — Migration 005: multi-TV subscribers, plan catalog seed,
--                       customer schema extensions, transactions view
-- =============================================================

-- -------------------------------------------------------------
-- Extend customers with extra Hathway-side identifiers
-- -------------------------------------------------------------
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS account_no TEXT,
  ADD COLUMN IF NOT EXISTS boc_number TEXT,
  ADD COLUMN IF NOT EXISTS service_started_at DATE,
  ADD COLUMN IF NOT EXISTS secondary_tv_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_customers_account_no ON public.customers(account_no);
CREATE INDEX IF NOT EXISTS idx_customers_boc_number ON public.customers(boc_number);

-- -------------------------------------------------------------
-- subscriber_boxes: one row per TV/STB (Main TV + Secondary TVs)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscriber_boxes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  network_id UUID NOT NULL REFERENCES public.networks(id) ON DELETE RESTRICT,
  is_main BOOLEAN NOT NULL DEFAULT FALSE,
  tv_label TEXT,
  stb_number TEXT NOT NULL,
  vc_number TEXT,
  boc_number TEXT,
  mac_id TEXT,
  plan_id UUID REFERENCES public.plans(id) ON DELETE SET NULL,
  current_plan_name TEXT,
  monthly_amount NUMERIC(10,2),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'suspended', 'expired', 'hold')),
  service_started_at DATE,
  activation_date DATE,
  plan_expiry DATE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (network_id, stb_number)
);

CREATE INDEX IF NOT EXISTS idx_boxes_customer ON public.subscriber_boxes(customer_id);
CREATE INDEX IF NOT EXISTS idx_boxes_network ON public.subscriber_boxes(network_id);
CREATE INDEX IF NOT EXISTS idx_boxes_status ON public.subscriber_boxes(status);
CREATE INDEX IF NOT EXISTS idx_boxes_expiry ON public.subscriber_boxes(plan_expiry);
CREATE INDEX IF NOT EXISTS idx_boxes_is_main ON public.subscriber_boxes(customer_id, is_main);

CREATE TRIGGER trg_boxes_updated_at
  BEFORE UPDATE ON public.subscriber_boxes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Only one Main TV per customer
CREATE UNIQUE INDEX IF NOT EXISTS idx_boxes_one_main
  ON public.subscriber_boxes(customer_id) WHERE is_main = TRUE;

-- -------------------------------------------------------------
-- Backfill: every existing customer's stb becomes a Main TV row
-- -------------------------------------------------------------
INSERT INTO public.subscriber_boxes (
  customer_id, network_id, is_main, tv_label,
  stb_number, vc_number, current_plan_name, monthly_amount,
  status, plan_expiry, service_started_at
)
SELECT
  id, network_id, TRUE, 'Main TV',
  stb_number, vc_number, current_plan, monthly_amount,
  status, plan_expiry, service_started_at
FROM public.customers c
WHERE c.stb_number IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.subscriber_boxes b
    WHERE b.customer_id = c.id AND b.is_main = TRUE
  );

-- -------------------------------------------------------------
-- RLS for subscriber_boxes (mirrors customers)
-- -------------------------------------------------------------
ALTER TABLE public.subscriber_boxes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS boxes_boss_all ON public.subscriber_boxes;
CREATE POLICY boxes_boss_all ON public.subscriber_boxes
  FOR ALL
  USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

DROP POLICY IF EXISTS boxes_network_read ON public.subscriber_boxes;
CREATE POLICY boxes_network_read ON public.subscriber_boxes
  FOR SELECT
  USING (
    public.current_user_role() IN ('callcenter', 'field')
    AND network_id = public.current_user_network()
  );

DROP POLICY IF EXISTS boxes_cc_write ON public.subscriber_boxes;
CREATE POLICY boxes_cc_write ON public.subscriber_boxes
  FOR ALL
  USING (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  )
  WITH CHECK (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  );

-- -------------------------------------------------------------
-- Seed plans catalog (common Hathway Karnataka packs)
-- These are placeholder defaults; the boss can edit / add more.
-- -------------------------------------------------------------
INSERT INTO public.plans (network_id, hathway_plan_code, name, monthly_price, category, is_active)
SELECT n.id, t.plan_code, t.plan_name, t.plan_price, t.plan_cat, TRUE
FROM public.networks n
CROSS JOIN (VALUES
  ('NCF_130', 'NCF Base Pack (100 SD)', 130.00, 'base'),
  ('NCF_160', 'NCF Base Pack (HD)', 160.00, 'base'),
  ('FTA_FREE', 'Free-to-Air Only', 0.00, 'base'),
  ('SILVER',   'Silver Pack',       199.00, 'value'),
  ('GOLD',     'Gold Pack',         299.00, 'value'),
  ('DIAMOND',  'Diamond Pack',      399.00, 'value'),
  ('PLATINUM', 'Platinum Pack',     499.00, 'premium'),
  ('SPORTS',   'Sports Add-on',     199.00, 'addon'),
  ('KIDS',     'Kids Add-on',        99.00, 'addon'),
  ('REGIONAL_KN', 'Kannada Regional Pack', 149.00, 'regional'),
  ('HD_ULTRA', 'HD Ultra Pack',     599.00, 'premium')
) AS t(plan_code, plan_name, plan_price, plan_cat)
ON CONFLICT (network_id, hathway_plan_code) DO NOTHING;

-- -------------------------------------------------------------
-- transactions_view: unified payment + automation-job timeline
-- -------------------------------------------------------------
CREATE OR REPLACE VIEW public.transactions_view AS
SELECT
  p.id                            AS id,
  'payment'::text                 AS kind,
  p.customer_id                   AS customer_id,
  p.network_id                    AS network_id,
  p.amount                        AS amount,
  p.payment_method                AS detail_type,
  p.payment_reference             AS reference,
  p.status                        AS status,
  p.created_at                    AS happened_at,
  p.recorded_by                   AS actor_id,
  NULL::uuid                      AS related_job_id,
  p.notes                         AS notes
FROM public.payments p
UNION ALL
SELECT
  j.id                                              AS id,
  ('job_' || j.job_type)                            AS kind,
  j.customer_id                                     AS customer_id,
  j.network_id                                      AS network_id,
  NULL::numeric                                     AS amount,
  j.job_type                                        AS detail_type,
  COALESCE(j.proof_screenshot_url, j.error_message) AS reference,
  j.status                                          AS status,
  COALESCE(j.completed_at, j.started_at, j.created_at) AS happened_at,
  j.triggered_by                                    AS actor_id,
  j.id                                              AS related_job_id,
  NULL::text                                        AS notes
FROM public.automation_jobs j;

-- The view inherits RLS from the underlying tables. No extra grant needed.

-- -------------------------------------------------------------
-- A helper function for boss to bulk-import customers from CSV
-- (used by future bulk-import endpoint; kept here for reuse)
-- -------------------------------------------------------------
-- Skipped for now; can add when CSV import endpoint is built.
