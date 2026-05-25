-- =============================================================
-- ARKS — Hathway metrics, report catalog, and plan catalog
-- Migration 004: integration layer for live Hathway data
-- =============================================================

-- -------------------------------------------------------------
-- network_metrics: time-series snapshots of Hathway dashboard data
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.network_metrics (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  network_id UUID NOT NULL REFERENCES public.networks(id) ON DELETE RESTRICT,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actual_balance NUMERIC(12,2),
  inventory_balance INTEGER,
  active_subscribers INTEGER,
  inactive_subscribers INTEGER,
  total_subscribers INTEGER,
  expiring_7d INTEGER,
  free_inventories INTEGER,
  purge_inventories INTEGER,
  last_refreshed_hathway TEXT,
  raw_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  source TEXT NOT NULL DEFAULT 'master_dashboard'
);
CREATE INDEX IF NOT EXISTS idx_network_metrics_network_time
  ON public.network_metrics(network_id, fetched_at DESC);

-- -------------------------------------------------------------
-- hathway_reports_catalog: 30+ reports we can scrape on demand
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hathway_reports_catalog (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  url_path TEXT NOT NULL UNIQUE,
  category TEXT,
  description TEXT,
  scrape_priority INTEGER DEFAULT 5,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -------------------------------------------------------------
-- plans: catalog of Hathway packs. Populated once the pack-management
-- UI is mapped. Plan options will be scraped from frmAssignPlan.
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  network_id UUID REFERENCES public.networks(id) ON DELETE CASCADE,
  hathway_plan_code TEXT,
  name TEXT NOT NULL,
  monthly_price NUMERIC(10,2),
  category TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(network_id, hathway_plan_code)
);
CREATE INDEX IF NOT EXISTS idx_plans_network ON public.plans(network_id);
CREATE TRIGGER trg_plans_updated_at
  BEFORE UPDATE ON public.plans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -------------------------------------------------------------
-- automation_jobs: support new job types
-- -------------------------------------------------------------
ALTER TABLE public.automation_jobs
  DROP CONSTRAINT IF EXISTS automation_jobs_job_type_check;
ALTER TABLE public.automation_jobs
  ADD CONSTRAINT automation_jobs_job_type_check
  CHECK (job_type IN (
    'activate', 'deactivate', 'plan_change', 'recharge',
    'dashboard_sync', 'subscriber_sync', 'report_fetch'
  ));

-- -------------------------------------------------------------
-- RLS for the new tables
-- -------------------------------------------------------------
ALTER TABLE public.network_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hathway_reports_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS metrics_boss_all ON public.network_metrics;
CREATE POLICY metrics_boss_all ON public.network_metrics
  FOR ALL
  USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

DROP POLICY IF EXISTS metrics_cc_read ON public.network_metrics;
CREATE POLICY metrics_cc_read ON public.network_metrics
  FOR SELECT
  USING (
    public.current_user_role() = 'callcenter'
    AND network_id = public.current_user_network()
  );

DROP POLICY IF EXISTS catalog_boss_read ON public.hathway_reports_catalog;
CREATE POLICY catalog_boss_read ON public.hathway_reports_catalog
  FOR SELECT
  USING (public.current_user_role() = 'boss');

DROP POLICY IF EXISTS plans_boss_all ON public.plans;
CREATE POLICY plans_boss_all ON public.plans
  FOR ALL
  USING (public.current_user_role() = 'boss')
  WITH CHECK (public.current_user_role() = 'boss');

DROP POLICY IF EXISTS plans_read_authenticated ON public.plans;
CREATE POLICY plans_read_authenticated ON public.plans
  FOR SELECT
  USING (auth.uid() IS NOT NULL);

-- -------------------------------------------------------------
-- Seed: the 30+ Hathway reports we discovered
-- -------------------------------------------------------------
INSERT INTO public.hathway_reports_catalog (name, url_path, category, scrape_priority) VALUES
  ('Customer Master Report', 'rptCustomerMaster.aspx', 'customer', 1),
  ('CUSTOMER MASTER SUMMARY REPORT', 'rptCustomerMasterSummaryReport.aspx', 'customer', 2),
  ('Active/Inactive Service Status', 'rptserviceActDact.aspx', 'customer', 1),
  ('Plan Expiry Report', 'rptExpiry.aspx', 'subscription', 1),
  ('Top Up Required Report', 'rptExpiry_new.aspx', 'subscription', 2),
  ('Expired Report', 'rptExpired.aspx', 'subscription', 2),
  ('Daily Plan Cancellation Report', 'rptcustcandetails.aspx', 'subscription', 3),
  ('Customer Modification Report', 'rptCustomerModify.aspx', 'customer', 5),
  ('Customer Last Five Transactions', 'rptCustomerLastFive.aspx', 'transaction', 3),
  ('Transaction Report', 'rptTransaction.aspx', 'transaction', 2),
  ('Transaction Summary', 'rptLCOAllDetailsNew.aspx', 'transaction', 1),
  ('Receipt Entry Report', 'rptReceiptEntry.aspx', 'transaction', 3),
  ('Bulk Transaction Report', 'rptBulkTransaction.aspx', 'transaction', 4),
  ('STB Top-up Report', 'STB_Top_UpReport.aspx', 'transaction', 4),
  ('Available Balance Report (LCO wise)', 'rptAvailableBalance.aspx', 'finance', 2),
  ('LCO Collection Details', 'rptsplcoprecolldetails.aspx', 'finance', 3),
  ('LCO Party Ledger Report', 'rptLCOPartyLedger.aspx', 'finance', 3),
  ('Consolidated LCO Statement', 'RptConsolidatedStatement.aspx', 'finance', 2),
  ('Lco Payment Revoke Report', 'rptLCOPaymentRevoke.aspx', 'finance', 5),
  ('STB Wallet Party Ledger Report', 'rptINVPrePartyLedger.aspx', 'finance', 5),
  ('Customer Auto Renewal', 'rptCustAutoRenewal.aspx', 'subscription', 4),
  ('Bulk Discount Report', 'rptBulkDiscount.aspx', 'transaction', 5),
  ('Bulk Upload Process', 'rptBulkUpload.aspx', 'bulk', 5),
  ('Bulk File Process Status', 'rptBulkFileProcess.aspx', 'bulk', 5),
  ('Bulk ACT/DEACT Status', 'rptBulkACTDCTFileProcess.aspx', 'bulk', 4),
  ('Bulk ACT/DEACT Scheduler Status', 'rptbulkACD_DEACTSch.aspx', 'bulk', 5),
  ('Bulk Scheduler Process Status', 'rptBulkActFileProcess.aspx', 'bulk', 5),
  ('Bulk Ecaf Report', 'rptBulkEcafReport.aspx', 'bulk', 5),
  ('Complaint Management', 'rptOAPComplaint.aspx', 'support', 3),
  ('SMS Delivery Report', 'rptSmsDelivery.aspx', 'support', 5),
  ('Notification Report', 'rptLcoWiseNotification.aspx', 'support', 5),
  ('Notification Sent Report', 'rptNotificationSent.aspx', 'support', 5),
  ('New Selfcare Transaction Report', 'rptAddPlanTransSelfMSO.aspx', 'transaction', 4),
  ('User Details Report (LCO wise)', 'rptLcowiseUserdetails.aspx', 'admin', 5),
  ('User Details Report', 'rptUserdetailsMSOwiseDet.aspx', 'admin', 5),
  ('Global Search', 'rptGlobalSearch.aspx', 'customer', 4),
  ('WinBack Scheme Report', 'WinbackScheme.aspx', 'finance', 5),
  ('Reprint POD', 'rptReprintPODReport.aspx', 'transaction', 5),
  ('Ecaf Report SP', 'rptEcafCustDetailssp.aspx', 'customer', 5),
  ('Inventory Bulk Warehouse Validation', 'rptInvBulkwhrehousevalidation.aspx', 'inventory', 5),
  ('Self Help Tool', 'rptSelfHelpTool.aspx', 'support', 5),
  ('Non-CAS Report Hub', 'rptnoncasreport.aspx', 'index', 1),
  ('Legal Details', 'rptHwaylcolegelDet.aspx', 'admin', 5),
  ('E-CAF Customer Details', 'rptEcafCustDetails.aspx', 'customer', 4)
ON CONFLICT (url_path) DO NOTHING;

-- -------------------------------------------------------------
-- Seed: the Sri Mahalakshmi metrics snapshot we just captured
-- (will be replaced by automated syncs going forward)
-- -------------------------------------------------------------
INSERT INTO public.network_metrics (
  network_id, actual_balance, inventory_balance,
  active_subscribers, inactive_subscribers, total_subscribers,
  expiring_7d, free_inventories, purge_inventories,
  last_refreshed_hathway, source
)
SELECT
  id, 513.46, 0, 451, 260, 711, 116, 5, 0,
  '15-05-2026 09:39:25 am', 'manual_seed'
FROM public.networks
WHERE hathway_account_id = '1339024711';
