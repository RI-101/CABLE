# ARKS — Task Tracker

> Update this file as work progresses. Mark tasks with [x] when done, [ ] when pending, [~] when in progress.
> Last updated: 2026-05-25

---

## Phase 1 — Foundation ✅ DONE

- [x] IMPLEMENTATION.md locked spec written
- [x] Next.js 14 scaffold + Tailwind + TypeScript strict tsconfig
- [x] Supabase migrations: 001 schema, 002 RLS, 003 cron/functions
- [x] `lib/supabase/{client,server,service}.ts`
- [x] `lib/encryption.ts` — AES-256-GCM
- [x] `middleware.ts` — role gate, JSON 401 for `/api/*`
- [x] Login page + server action
- [x] Dashboard shell + role stubs (boss, callcenter, field)
- [x] `.env.local.example`, `.gitignore`, `README.md`
- [x] DB applied to live Supabase (`pldzrkwgzymggvqsosrj`)
- [x] Boss user provisioned (`rishi.s1575@gmail.com`)

---

## Phase 2 — Core Data Layer ✅ DONE

- [x] API routes: customers (CRUD + search), payments/record, complaints (+resolve), automation (activate/status), networks/credentials, reports/boss-summary
- [x] Zod schemas on every API boundary
- [x] `lib/audit.ts` — writes `audit_log` on every state change
- [x] `lib/api.ts` — rate limiting (100 req/min) + error envelope
- [x] Customer search: ilike on name/phone/STB/VC

---

## Phase 3 — Dashboards (Real Data) ✅ MOSTLY DONE

- [x] Boss home: live counts (active boxes, expiring soon, complaints, queued jobs)
- [x] Boss customers: list, full-text search, add-customer form
- [x] Boss settings: per-network Hathway credentials with encryption
- [x] Boss reports: month-to-date revenue per network
- [x] Boss employees: read-only user list
- [x] Call Center home: customer search + open-complaints panel
- [x] Call Center payments + complaints list pages
- [x] Field tasks page (mobile-first)
- [x] Shared customer detail page `/customer/[id]` with payment/complaint actions
- [ ] Supabase Realtime subscriptions for live job updates (wire when worker deployed)
- [ ] Revenue chart (needs charting lib decision — or use existing Recharts on transactions page)

---

## Phase 3.5 — Transactions, Analytics, Pack Management ✅ DONE

- [x] Migration 005: `subscriber_boxes`, `customers.account_no/boc_number/service_started_at/secondary_tv_count`, `transactions_view`
- [x] Plan catalog seeded: 33 plans across 3 networks (base/value/premium/regional/addon)
- [x] APIs: `/api/transactions`, `/api/analytics/revenue`, `/api/analytics/operations`, `/api/customers/export`, `/api/subscriber-boxes`, `/api/plans`
- [x] `/boss/customers` — full table with search/filter, 8-column sort, CSV export, all fields (Customer/Address/BOC/Status/Start/End/Package/Network/Main+Secondary TV)
- [x] `/boss/transactions` — 8 KPI cards, per-network breakdown, 5 recharts charts (6-month revenue line, network active-subs pie, payment-method bar, jobs-status bar, network capacity stacked bar), live transaction timeline
- [x] `/boss/pack-management` — 4 KPI cards, plan catalog browser, per-TV table with Main/Secondary toggle, search, status filter, activate trigger per box

---

## Phase 4 — Automation Worker ✅ LOGIN + DASHBOARD SYNC LIVE

- [x] Python project scaffold + Dockerfile
- [x] `HathwayAgent` with login + session reuse + modal dismissal
- [x] Job poller loop (`main.py`) with atomic claim + retry/backoff
- [x] Agent reuse cache (one warm browser per network, < 9 min TTL)
- [x] AES-256-GCM encryption — Node↔Python wire-compatibility verified
- [x] Screenshot capture + Supabase Storage upload
- [x] `automation-proof` Storage bucket created
- [x] `test_setup.py` for local validation
- [x] Portal exploration scripts (inspect_login, inspect_home, inspect_assignplan, inspect_real_search, inspect_deep, inspect_reports, inspect_reports_full, inspect_main_tv, inspect_add_plan_popup)
- [x] **CAPTCHA solver via ddddocr — 10/10 accuracy on real captchas**
- [x] **Real Hathway login working autonomously**
- [x] **All modals auto-dismissed** (OTP, splash promos, Kannada Music popup, Update Customer Details)
- [x] **`dashboard_sync` action** — scrapes wallet balance, active/inactive/total counts, expiring-7d
- [x] **All 3 networks synced live** — 2,388 total subscribers tracked
- [x] PORTAL_MAP.md — comprehensive reference doc
- [x] **Main TV tab found** (`#MasterBody_lnkAddon1`) — full pack-management surface mapped
- [x] **Add Plan popup mapped** — Payterm/Type radios, broadcaster filter, pack grid with checkboxes, Add submit
- [x] `actions/activate.py` — full chain: search → Main TV → Add Plan → select pack → submit
- [x] `actions/quick_recharge.py` — `recharge` job type for plan extension
- [x] TEST_MODE protects against destructive submit during selector validation
- [x] **TEST_MODE activate validated end-to-end** — 5 screenshots, full chain executed, submit safely skipped
- [x] Migration 006: plans table enriched with MRP/LCO/BC prices, SD/HD counts, payterm_days, source, last_scraped_at
- [x] **Pack catalog scraped live** — 90 unique packs × 3 networks = 270 plan rows, prices ₹0–₹495.60
- [x] `/boss/pack-management` — full catalog table with 9 sortable columns, search, payterm/HD filters, CSV export

### Remaining in Phase 4

- [ ] Fix pack-select checkbox JS-click to fire onchange handler (Selected-Count stays 0 after checkbox click)
- [ ] **First REAL recharge against a test STB** — validates end-to-end then disable TEST_MODE
- [ ] Scrape packs at 90/180/360-day filters (30-day radio click in last run didn't trigger refresh)
- [ ] Deploy worker to Railway

---

## Phase 4.5 — Reports & Metrics Integration ✅ DONE

- [x] Migration 004: `network_metrics`, `hathway_reports_catalog`, `plans` tables
- [x] 44 Hathway reports catalogued with URLs and categories
- [x] `actions/dashboard_sync.py` — Python sync function
- [x] `POST /api/networks/[id]/sync` — boss-only sync trigger
- [x] `GET /api/networks/[id]/metrics` — historical metric snapshots
- [x] `GET /api/reports/catalog` — full report catalog
- [x] Boss home dashboard rebuilt with live per-network metrics
- [x] `/boss/reports/hathway` — full report catalog browser with per-network sync buttons

---

## Phase 4.6 — Tickets & Tamper System ✅ DONE

- [x] Migration 008: tickets + tamper tables
- [x] `lib/tickets.ts` — ticket creation helpers
- [x] `/api/tickets` — CRUD
- [x] `POST /api/tamper/run` — trigger tamper detection
- [x] `GET /api/tamper` — list tamper records
- [x] `/boss/tickets` — all tickets view
- [x] `/callcenter/tickets` — CC ticket view
- [x] `/onfield/tickets` — field ticket view
- [x] `/packmanager/tickets/[id]` — ticket resolution form
- [x] `/boss/reports?tab=tamper` — tamper review

---

## Phase 4.7 — Customer Import ✅ DONE

- [x] `POST /api/customers/import/preview` — parse Excel, return preview
- [x] `POST /api/customers/import/commit` — upsert customers from Excel
- [x] `/boss/customers` ImportExcelDialog — upload ViewCustomer.xls, review mapping, commit
- [x] `scripts/import-mahalakshmi.ts` — one-off import script for Mahalakshmi data

---

## Phase 5 — Notifications + Polish ⏳ NOT STARTED

- [ ] Twilio WhatsApp integration
- [ ] Notification templates: `activation_success`, `payment_receipt`, `expiry_reminder_3d`, `complaint_acknowledged`, `complaint_resolved`
- [ ] `pg_cron` schedules for expiry reminders
- [ ] Boss audit-log viewer
- [ ] Reports export (CSV first, PDF later)
- [ ] Production deploy: Vercel + Railway (see DEPLOY.md)
- [ ] Provision employee accounts (callcenter × 3 + field × N + pack_manager × 1)

---

## Phase 6 — Realtime & Polish ⏳ NOT STARTED

- [ ] Supabase Realtime: wire `automation_jobs` channel on CC dashboard
- [ ] Supabase Realtime: `complaints:status=eq.open` alerts on all dashboards
- [ ] Supabase Realtime: `complaints:assigned_to=eq.X` for field employees
- [ ] Revenue chart on boss home (recharts, 6-month)
- [ ] Mobile PWA manifest for field role

---

## Open Items — Requires User Action

| # | Item                                                               | Status |
|---|--------------------------------------------------------------------|--------|
| 1 | Enter Hathway credentials for all 3 networks via `/boss/settings`  | open   |
| 2 | Run first REAL recharge on a test STB → then disable TEST_MODE     | open   |
| 3 | Deploy web app to Vercel (`vercel deploy --prod`)                  | open   |
| 4 | Deploy worker to Railway (`railway up` from `automation/`)         | open   |
| 5 | Sign up for Twilio WhatsApp sandbox; paste creds into env          | open   |
| 6 | Provision callcenter/field/pack_manager accounts (`npm run user:create`) | open |

---

## Council Builds (2026-05-25)

- [x] **CC proactive renewal list** — CC home shows customers expiring in next 3 days with tap-to-call and one-click activate. Sorted by urgency.
- [x] **Boss wallet low-balance alerts** — Critical banner (<₹200) and warning banner (<₹500) per network. Activations will fail if wallet runs dry.
- [x] **Boss cash collection daily view** — Shows each employee's cash collections today (name, count, total). Only appears when there are cash payments.
- [x] **Revenue forecast (boss reports)** — Next 30 days split by week: customer count + expected ₹ per week based on expiry dates.
- [x] **Area complaint cluster alert** — Boss and field dashboards show banner when 3+ complaints from same area in 6 hours. Suggests one field visit may fix all.
- [x] **Churn early warning** — Boss dashboard stat card: customers expired 5+ days with no renewal (high churn risk).
- [x] **Failed jobs alert** — Boss dashboard banner + stat card when automation jobs fail today. Prevents silent activation failures.
- [x] **Today's operations row** — Boss dashboard second stat row: collected today, activations today, complaints resolved, churn risk, failed jobs.
- [x] **Outstanding balance per customer** — Migration 016 adds `outstanding_balance` to customers. When pack manager overrides with underpayment, shortfall is tracked. CC sees "owes ₹X from last month" on customer card.
- [x] **Disconnection ticket flow** — CC can raise a "Disconnection" ticket. Auto-assigned to field employee. Field sees equipment recovery checklist (STB, remote, adapter, cable, card). Resolved with list of items collected.
- [x] Migration 016 applied: `customers.outstanding_balance`, `tickets.equipment_recovered`, disconnection ticket type.

## Recently Completed (2026-05-25)

- [x] Removed screenshot URL field from CC complaint form — no file upload on platform
- [x] Tamper dismiss/review now accessible to pack_manager role (scoped to own network)
- [x] Pack manager home shows pending tamper alerts with dismiss button + reason input
- [x] Boss reports page shows full tamper audit log — ALL records including dismissed, who dismissed, when, and reason
- [x] TamperReviewSchema added to validation.ts (was missing)
- [x] `reviewer:users!reviewed_by(full_name)` join added to tamper queries for audit trail

## Known Bugs / Tech Debt

- [ ] Pack-select checkbox JS-click doesn't fire onchange → Selected-Count stays 0 in Add Plan popup
- [ ] 30-day payterm radio click in pack scraper didn't trigger grid refresh (only 30d packs scraped; 90/180/360 missing)
- [ ] `field/` stub pages still exist alongside active `onfield/` pages — remove legacy stubs
- [ ] Supabase Realtime subscriptions not yet wired in any frontend component
- [ ] Rate limiter uses in-memory LRU (single Vercel instance only) — upgrade to Upstash if multi-instance

---

## Completed One-Off Tasks

- [x] DB migrations 001–015 applied to live Supabase
- [x] Boss user provisioned
- [x] Three networks seeded in `networks` table
- [x] `automation-proof` Storage bucket created
- [x] AES-256-GCM Node↔Python wire-compatibility verified
- [x] Real Hathway portal mapped end-to-end via inspect scripts
- [x] Pack catalog scraped: 270 plan rows live in DB
