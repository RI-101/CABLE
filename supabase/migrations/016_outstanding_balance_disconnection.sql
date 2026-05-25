-- =============================================================
-- ARKS — Migration 016: outstanding balance + disconnection flow
-- =============================================================

-- 1. Track underpayments per customer (running balance customer owes)
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS outstanding_balance DECIMAL(10,2) NOT NULL DEFAULT 0;

-- 2. Add disconnection to ticket_type (STB recovery + Hathway deactivation flow)
ALTER TABLE public.tickets
  DROP CONSTRAINT IF EXISTS tickets_ticket_type_check;

ALTER TABLE public.tickets
  ADD CONSTRAINT tickets_ticket_type_check
  CHECK (ticket_type IN ('complaint', 'activation', 'special', 'disconnection'));

-- 3. Equipment recovered field for disconnection tickets
ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS equipment_recovered JSONB DEFAULT NULL;
