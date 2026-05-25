-- =============================================================
-- ARKS — Migration 006: enrich plans table with real Hathway data
-- (MRP / BC price / SD+HD channel counts / payterm / source)
-- =============================================================

ALTER TABLE public.plans
  ADD COLUMN IF NOT EXISTS mrp_price NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS bc_price NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS sd_count INTEGER,
  ADD COLUMN IF NOT EXISTS hd_count INTEGER,
  ADD COLUMN IF NOT EXISTS payterm_days INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS type_label TEXT,
  ADD COLUMN IF NOT EXISTS broadcaster TEXT,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'seed',
  ADD COLUMN IF NOT EXISTS last_scraped_at TIMESTAMPTZ;

-- Add an index for the common queries
CREATE INDEX IF NOT EXISTS idx_plans_source_payterm
  ON public.plans(source, payterm_days);
CREATE INDEX IF NOT EXISTS idx_plans_network_active
  ON public.plans(network_id, is_active);

-- Drop the old uniqueness (network_id, hathway_plan_code) and recreate
-- including payterm_days so the same pack at 30/90/180/360 days is allowed.
ALTER TABLE public.plans
  DROP CONSTRAINT IF EXISTS plans_network_id_hathway_plan_code_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'plans_network_code_payterm_unique'
  ) THEN
    ALTER TABLE public.plans
      ADD CONSTRAINT plans_network_code_payterm_unique
      UNIQUE (network_id, hathway_plan_code, payterm_days);
  END IF;
END $$;
