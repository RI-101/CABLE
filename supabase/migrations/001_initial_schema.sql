-- =============================================================
-- ARKS — Initial Schema
-- Run in order: 001 → 002 → 003 → seed
-- =============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -------------------------------------------------------------
-- Generic updated_at trigger
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -------------------------------------------------------------
-- networks (tenants)
-- -------------------------------------------------------------
CREATE TABLE public.networks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  hathway_account_id TEXT NOT NULL UNIQUE,
  hathway_username_encrypted TEXT,
  hathway_password_encrypted TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TRIGGER trg_networks_updated_at
  BEFORE UPDATE ON public.networks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -------------------------------------------------------------
-- users (extends auth.users)
-- -------------------------------------------------------------
CREATE TABLE public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('boss', 'callcenter', 'field')),
  network_id UUID REFERENCES public.networks(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_network_required_for_non_boss
    CHECK (role = 'boss' OR network_id IS NOT NULL)
);
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -------------------------------------------------------------
-- customers
-- -------------------------------------------------------------
CREATE TABLE public.customers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  network_id UUID NOT NULL REFERENCES public.networks(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  whatsapp TEXT,
  address TEXT NOT NULL,
  area TEXT,
  stb_number TEXT NOT NULL,
  vc_number TEXT,
  current_plan TEXT,
  plan_expiry DATE,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'suspended', 'expired')),
  monthly_amount NUMERIC(10,2),
  last_recharge_date DATE,
  last_recharge_amount NUMERIC(10,2),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT customers_stb_unique_per_network UNIQUE (network_id, stb_number)
);
CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX idx_customers_network ON public.customers(network_id);
CREATE INDEX idx_customers_status ON public.customers(status);
CREATE INDEX idx_customers_expiry ON public.customers(plan_expiry);
CREATE INDEX idx_customers_phone ON public.customers(phone);
CREATE INDEX idx_customers_search_text ON public.customers
  USING gin (to_tsvector('simple',
    coalesce(full_name,'') || ' ' ||
    coalesce(phone,'') || ' ' ||
    coalesce(stb_number,'') || ' ' ||
    coalesce(vc_number,'')
  ));

-- -------------------------------------------------------------
-- payments
-- -------------------------------------------------------------
CREATE TABLE public.payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  network_id UUID NOT NULL REFERENCES public.networks(id) ON DELETE RESTRICT,
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi', 'bank_transfer', 'other')),
  payment_reference TEXT,
  recorded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'recorded'
    CHECK (status IN ('recorded', 'verified', 'disputed')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_payments_customer ON public.payments(customer_id, created_at DESC);
CREATE INDEX idx_payments_network ON public.payments(network_id, created_at DESC);

-- -------------------------------------------------------------
-- automation_jobs (the queue)
-- -------------------------------------------------------------
CREATE TABLE public.automation_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  network_id UUID NOT NULL REFERENCES public.networks(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES public.payments(id) ON DELETE SET NULL,
  job_type TEXT NOT NULL
    CHECK (job_type IN ('activate', 'deactivate', 'plan_change', 'recharge')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'retrying')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB NOT NULL DEFAULT '{}'::jsonb,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  error_message TEXT,
  proof_screenshot_url TEXT,
  triggered_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_automation_jobs_pending ON public.automation_jobs(status, scheduled_at)
  WHERE status IN ('pending', 'retrying');
CREATE INDEX idx_automation_jobs_customer ON public.automation_jobs(customer_id, created_at DESC);
CREATE INDEX idx_automation_jobs_network ON public.automation_jobs(network_id, created_at DESC);

-- -------------------------------------------------------------
-- complaints
-- -------------------------------------------------------------
CREATE TABLE public.complaints (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  network_id UUID NOT NULL REFERENCES public.networks(id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN (
    'no_signal', 'audio_issue', 'channel_missing',
    'stb_issue', 'billing', 'activation_delay', 'other'
  )),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'assigned', 'in_progress', 'resolved', 'escalated')),
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  logged_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  resolution_notes TEXT,
  sla_deadline TIMESTAMPTZ,
  timer_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TRIGGER trg_complaints_updated_at
  BEFORE UPDATE ON public.complaints
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX idx_complaints_status ON public.complaints(status);
CREATE INDEX idx_complaints_assigned ON public.complaints(assigned_to, status);
CREATE INDEX idx_complaints_network ON public.complaints(network_id, created_at DESC);

-- -------------------------------------------------------------
-- notifications log
-- -------------------------------------------------------------
CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  customer_id UUID REFERENCES public.customers(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'activation', 'deactivation', 'payment_receipt',
    'complaint_update', 'expiry_reminder', 'plan_change'
  )),
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'sms', 'email')),
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'delivered', 'failed')),
  provider_message_id TEXT,
  error_message TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_notifications_customer ON public.notifications(customer_id, sent_at DESC);

-- -------------------------------------------------------------
-- audit_log
-- -------------------------------------------------------------
CREATE TABLE public.audit_log (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  actor_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  network_id UUID REFERENCES public.networks(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_audit_log_actor ON public.audit_log(actor_user_id, created_at DESC);
CREATE INDEX idx_audit_log_entity ON public.audit_log(entity_type, entity_id);
