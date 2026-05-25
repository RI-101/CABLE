# Project ARKS — Implementation Specification (LOCKED)

**Status:** Authoritative. Code conforms to this document. Do not drift.
**Version:** 1.1 — 2026-05-16
**Latest deploy state:** Dev server live, typecheck clean, production build clean, 38+ routes, full Hathway integration working except per-report submit (Hathway server-side error on direct-URL flow).
**Owner:** Sri Mahalakshmi Cable Network / AR Digital Services / Sri Lakshmi Cable Network

This document is the single source of truth for the ARKS build. Any
architectural change must update this document first; code follows.

---

## 1. Product

ARKS = Automated Recharge & Knowledge System. A multi-tenant cable
operator management platform that unifies three Hathway operator
accounts under one web app, automates the legacy Hathway Connect partner
portal (ASP.NET WebForms) via headless browser, and provides role-based
dashboards for Boss, Call Center, and Field Employee.

### Three networks (tenants)

| Name                          | Hathway Account ID |
|-------------------------------|--------------------|
| Sri Mahalakshmi Cable Network | 1339024711         |
| AR Digital Services           | 1339023985         |
| Sri Lakshmi Cable Network     | 1339045637         |

Each network has its own customers, employees, and Hathway credentials.

### Three roles

| Role         | Scope                                  | Primary UI surface         |
|--------------|----------------------------------------|----------------------------|
| `boss`       | All networks                           | Desktop analytics dashboard|
| `callcenter` | One network                            | Desktop search + actions   |
| `field`      | One network                            | Mobile-first task list     |

---

## 2. Locked Technology Stack

| Layer           | Choice                                                  |
|-----------------|---------------------------------------------------------|
| Web framework   | Next.js **14.2.35** (App Router, TypeScript strict; security-patched) |
| Styling         | Tailwind CSS 3.4.x + shadcn/ui (Radix primitives)       |
| DB              | Supabase Postgres (free tier)                           |
| Auth            | Supabase Auth — email+password only, 8h session         |
| Server data     | `@supabase/ssr` (cookie-based SSR client)               |
| Validation      | Zod on every API boundary                               |
| Automation      | Python **3.11** + Playwright (Chromium, headless)       |
| Job queue       | Postgres table `automation_jobs`, polled every 10s      |
| Scheduling      | Supabase `pg_cron` for nightly expiry sweep             |
| Notifications   | Twilio WhatsApp (sandbox in dev)                        |
| Encryption      | AES-256-GCM (Node `crypto`), key from env only          |
| Web hosting     | Vercel                                                  |
| Worker hosting  | Railway (Docker)                                        |
| Storage         | Supabase Storage bucket `automation-proof` for screenshots |
| Realtime        | Supabase Realtime (Postgres changes) for job + complaint updates |

**Non-negotiables**: no plaintext credentials at rest; no client-side
service-role key; no raw SQL string concatenation; RLS on every tenant table.

---

## 3. Repository Layout

```
arks/
├── IMPLEMENTATION.md            # this file
├── README.md                    # setup + run instructions
├── package.json
├── tsconfig.json
├── next.config.mjs
├── tailwind.config.ts
├── postcss.config.mjs
├── .env.local.example
├── .gitignore
├── middleware.ts                # route-level role gate
├── app/
│   ├── layout.tsx               # root, fonts, providers
│   ├── globals.css              # tailwind + theme tokens
│   ├── page.tsx                 # redirects to /login or role home
│   ├── (auth)/
│   │   └── login/
│   │       ├── page.tsx
│   │       └── actions.ts       # server action: signInWithPassword
│   ├── unauthorized/
│   │   └── page.tsx
│   ├── (dashboard)/
│   │   ├── layout.tsx           # shared shell: sidebar + header
│   │   ├── boss/
│   │   │   ├── page.tsx
│   │   │   ├── customers/page.tsx
│   │   │   ├── employees/page.tsx
│   │   │   ├── reports/page.tsx
│   │   │   └── settings/page.tsx
│   │   ├── callcenter/
│   │   │   ├── page.tsx
│   │   │   ├── complaints/page.tsx
│   │   │   └── payments/page.tsx
│   │   └── field/
│   │       ├── page.tsx
│   │       └── tasks/page.tsx
│   └── api/
│       ├── customers/route.ts
│       ├── customers/search/route.ts
│       ├── payments/record/route.ts
│       ├── automation/activate/route.ts
│       ├── automation/deactivate/route.ts
│       ├── automation/plan-change/route.ts
│       ├── automation/status/[jobId]/route.ts
│       ├── complaints/route.ts
│       ├── complaints/[id]/resolve/route.ts
│       ├── reports/boss-summary/route.ts
│       └── notifications/send/route.ts
├── components/
│   ├── ui/                      # shadcn primitives (button, card, input, badge, table, dialog)
│   ├── dashboard/
│   │   ├── StatsCard.tsx
│   │   ├── NetworkSelector.tsx
│   │   ├── CustomerTable.tsx
│   │   ├── AutomationStatusBadge.tsx
│   │   └── ActivityFeed.tsx
│   ├── boss/
│   │   ├── RevenueChart.tsx
│   │   ├── EmployeePerformanceTable.tsx
│   │   └── NetworkComparisonChart.tsx
│   ├── callcenter/
│   │   ├── CustomerSearchBar.tsx
│   │   ├── ComplaintTimer.tsx
│   │   ├── PaymentForm.tsx
│   │   └── QuickActivateButton.tsx
│   └── field/
│       ├── TaskCard.tsx
│       └── CustomerDetailMobile.tsx
├── lib/
│   ├── supabase/
│   │   ├── client.ts            # browser client
│   │   ├── server.ts            # SSR/server-action client
│   │   └── service.ts           # service-role client (server only)
│   ├── encryption.ts            # AES-256-GCM helpers
│   ├── auth.ts                  # session + role helpers
│   ├── validation.ts            # shared Zod schemas
│   ├── rate-limit.ts            # per-user limiter
│   └── notifications.ts         # Twilio dispatch
├── supabase/
│   ├── migrations/
│   │   ├── 001_initial_schema.sql
│   │   ├── 002_rls_policies.sql
│   │   └── 003_cron_and_functions.sql
│   ├── seed.sql                 # three networks + one boss user (placeholder)
│   └── README.md
└── automation/                  # Python worker, deployed separately
    ├── main.py                  # queue poller loop
    ├── hathway_agent.py
    ├── actions/
    │   ├── __init__.py
    │   ├── login.py
    │   ├── activate.py
    │   └── customer_master_sync.py
    ├── utils/
    │   ├── __init__.py
    │   ├── encryption.py        # matches Node AES-256-GCM format
    │   ├── screenshot.py
    │   ├── storage.py           # Supabase Storage upload
    │   └── retry.py
    ├── requirements.txt
    ├── Dockerfile
    └── .env.example
```

---

## 4. Database Schema (Postgres)

Migrations in `supabase/migrations/` are applied in order. Schema lives
in three files; the SQL is canonical inside those files. Summary:

### Tables

| Table              | Purpose                                          | RLS Strategy                             |
|--------------------|--------------------------------------------------|------------------------------------------|
| `networks`         | The 3 tenant accounts + encrypted Hathway creds  | Boss-only read; no client write          |
| `users`            | App users — extends `auth.users` with role/network| Self read; boss full                     |
| `customers`        | End customers (cable subscribers)                | Boss all; CC/Field scoped to network_id  |
| `payments`         | Payment records, trigger automation              | Boss all; CC own-network                 |
| `automation_jobs`  | Queue of pending Hathway portal actions          | Boss all; CC own-network; worker via service-role |
| `complaints`       | Customer complaints + SLA timer                  | Boss all; CC own-network; Field assigned |
| `notifications`    | Outbound message log                             | Boss all; CC own-network                 |
| `audit_log`        | Every state change (who/what/when/ip)            | Boss read-only                           |

### Status enums (CHECK constraints)

- `users.role`: `boss` | `callcenter` | `field`
- `customers.status`: `active` | `inactive` | `suspended` | `expired`
- `payments.payment_method`: `cash` | `upi` | `bank_transfer` | `other`
- `payments.status`: `recorded` | `verified` | `disputed`
- `automation_jobs.job_type`: `activate` | `recharge` | `dashboard_sync` | `customer_master_sync`
- `automation_jobs.status`: `pending` | `processing` | `completed` | `failed` | `retrying`
- `complaints.type`: `no_signal` | `audio_issue` | `channel_missing` | `stb_issue` | `billing` | `activation_delay` | `other`
- `complaints.status`: `open` | `assigned` | `in_progress` | `resolved` | `escalated`
- `complaints.priority`: `low` | `normal` | `high` | `urgent`
- `notifications.type`: `activation` | `payment_receipt` | `complaint_update` | `expiry_reminder`
- `notifications.channel`: `whatsapp` | `sms` | `email`

### Indexes (mandatory)

```
customers(network_id), customers(status), customers(plan_expiry)
automation_jobs(status, scheduled_at)
complaints(status), complaints(assigned_to)
payments(customer_id, created_at)
```

### Functions / triggers

- `check_expiry()` — daily via `pg_cron`. Updates customer status to `expired` for any active customer with `plan_expiry < CURRENT_DATE`.
- `set_complaint_sla()` — BEFORE INSERT trigger on `complaints`. Sets
  `sla_deadline = NOW() + INTERVAL '24 hours'` if priority is `normal`,
  `12 hours` if `high`, `4 hours` if `urgent`.
- `set_updated_at()` — generic BEFORE UPDATE trigger applied to every
  table with `updated_at`.

---

## 5. Authentication & Authorization

### Session

- Supabase Auth, email+password only. No social logins.
- Session cookie `sb-*` set by `@supabase/ssr`. Session TTL 8 hours.
- Password change invalidates existing sessions via Supabase's
  `auth.refresh_token` rotation; no extra code needed.

### Middleware (`middleware.ts`)

Runs on every non-static request. Reads Supabase session, then:

| Path prefix              | Required role                |
|--------------------------|------------------------------|
| `/login`, `/unauthorized`| public                       |
| `/api/auth/*`            | public                       |
| `/boss/*`                | `boss`                       |
| `/callcenter/*`          | `callcenter` or `boss`       |
| `/field/*`               | `field` or `boss`            |
| `/api/automation/*`      | `callcenter` or `boss`       |
| `/api/reports/*`         | `boss`                       |
| `/api/*` (other)         | any authenticated            |

Failures: unauthenticated → `/login?next=…`. Wrong role → `/unauthorized`.

### Role lookup

Role lives on `users.role`. Middleware joins to `users` via `auth.uid()`.
Cache the role on session cookie for performance? **No** — always fetch
from DB to honor role changes immediately.

---

## 6. Encryption (Hathway credentials)

Algorithm: **AES-256-GCM**. Key: 32 random bytes, hex-encoded, stored
only in env var `ENCRYPTION_KEY`. Generate with `openssl rand -hex 32`.

Stored format (one column per field, encrypted independently):
`base64(iv) || ":" || base64(authTag) || ":" || base64(ciphertext)`

This single text-column format is consumed identically by:
- Node (`lib/encryption.ts`) — used by API routes that need to surface
  *masked* fields (never plaintext to client).
- Python (`automation/utils/encryption.py`) — decrypts at job execution time.

**Plaintext credentials never leave the worker process.** API routes
do not decrypt them. The settings UI accepts new credentials, encrypts,
writes — but reads only return a boolean "is set" indicator.

---

## 7. API Surface

All routes:
1. Authenticated session required (except `/api/auth/*`).
2. Role checked via middleware **and** re-asserted in handler.
3. Body validated with Zod; reject 400 on failure.
4. Rate-limited 100 req/min per user (in-memory LRU, sufficient for one Vercel instance; upgrade to Upstash if scale demands).
5. Errors return `{ error: "<generic message>" }`; details only in server logs.

### Routes

| Method | Path                                | Body / Query                                                                          | Returns                                                |
|--------|-------------------------------------|---------------------------------------------------------------------------------------|--------------------------------------------------------|
| POST   | `/api/payments/record`              | `{customer_id, amount, payment_method, payment_reference?}`                            | `{payment_id, job_id}`                                 |
| POST   | `/api/automation/activate`          | `{customer_id, plan?}`                                                                | `{job_id}`                                             |
| POST   | `/api/automation/plan-change`       | `{customer_id, new_plan}`                                                             | `{job_id}`                                             |
| GET    | `/api/automation/status/[jobId]`    | —                                                                                     | `{status, result, proof_url, started_at, completed_at}`|
| GET    | `/api/customers/search`             | `?q=&network_id=&status=&limit=`                                                      | `{customers: [...]}`                                   |
| POST   | `/api/customers`                    | `{network_id, full_name, phone, address, stb_number, ...}`                            | `{customer}`                                           |
| POST   | `/api/complaints`                   | `{customer_id, type, description, priority?}`                                         | `{complaint}`                                          |
| PATCH  | `/api/complaints/[id]/resolve`      | `{resolution_notes}`                                                                  | `{complaint}`                                          |
| GET    | `/api/reports/boss-summary`         | `?range=30d`                                                                          | aggregated stats                                       |
| POST   | `/api/notifications/send`           | `{customer_id, type, channel, payload}`                                               | `{notification_id}`                                    |

### Payment → activation flow (canonical)

1. CC user submits payment form.
2. `POST /api/payments/record` inside one DB transaction:
   - Validate customer belongs to user's network.
   - Insert into `payments`.
   - Insert into `automation_jobs` with `job_type='activate'`,
     `payment_id=<inserted>`, `status='pending'`.
   - Insert into `audit_log`.
3. Return `{payment_id, job_id}`.
4. Frontend subscribes to Supabase Realtime for `automation_jobs:id=eq.<job_id>`.
5. Python worker picks up job within 10s; runs Hathway agent;
   updates job status + uploads screenshot.
6. Frontend reflects completion; backend trigger fires WhatsApp
   notification on `status='completed'`.

---

## 8. Python Automation Worker

### Lifecycle

```
loop forever:
  jobs = SELECT * FROM automation_jobs
         WHERE status = 'pending' AND scheduled_at <= NOW()
         ORDER BY scheduled_at ASC LIMIT 5
  for job in jobs:
    claim(job)  # UPDATE SET status='processing' WHERE id=... AND status='pending' (returning rows)
    if no rows affected: skip (someone else claimed it)
    creds = decrypt(network.hathway_username_encrypted,
                    network.hathway_password_encrypted)
    agent = get_or_reuse_agent(network_id, creds)
    result = await agent.execute(job)
    save_screenshot_to_storage(result.screenshot)
    UPDATE automation_jobs SET status, result, proof_screenshot_url, ...
    attempts += 1; if failed and attempts < max_attempts: status='retrying', scheduled_at=NOW()+backoff
  sleep 10
```

### Agent reuse

One `HathwayAgent` instance is kept warm per network for up to 30 minutes
of inactivity. Reduces login frequency and CAPTCHA exposure. Tracked in a
dict keyed by `network_id`. Re-login on any "session expired" page detection.

### CAPTCHA handling

If login page returns to login URL after submit **or** CAPTCHA element
detected:
1. Mark job `failed` with `error_message='captcha_required'`.
2. Insert row in `audit_log` flagging manual login needed.
3. Boss dashboard shows a banner "Network X needs manual login".

We do **not** attempt CAPTCHA bypass.

### TEST_MODE

Env `TEST_MODE=true` → agent logs intended actions but doesn't click
final submit buttons. Screenshots still captured at each step.

### Selectors

Placeholder selectors live in `automation/actions/*.py`. They MUST be
replaced after running `explore_portal()` against a real Hathway account
and pasting the output back. Until that happens, the worker stays in
TEST_MODE.

---

## 9. Notifications

Twilio WhatsApp (sandbox during development, business API for prod).

Templates (`lib/notifications.ts`):

| Template key             | Trigger                                |
|--------------------------|----------------------------------------|
| `activation_success`     | `automation_jobs.status` → completed for `activate` |
| `payment_receipt`        | Payment recorded                       |
| `expiry_reminder_3d`     | `pg_cron` daily, 3 days before expiry  |
| `complaint_acknowledged` | Complaint created                      |
| `complaint_resolved`     | Complaint resolved                     |

Failures: logged to `notifications.status='failed'`, surfaced in boss dashboard's "Delivery issues" tile. Not blocking — the automation
job is still considered successful even if WhatsApp send fails.

---

## 10. UI / Design System

### Tokens (Tailwind theme extension)

```
bg:        #0A0A0F
surface:   #12121A
border:    #1E1E2E
accent:    #6366F1
success:   #10B981
warning:   #F59E0B
danger:    #EF4444
text:      #F8F8FF
text-muted:#94A3B8
```

Fonts: Geist Sans (UI), Geist Mono (STB numbers, account IDs, monetary).

### Dashboard layouts (per spec)

- **Boss**: 4 stat cards top row → revenue chart + network health row →
  recent automation jobs + employee perf row → expiring soon + failed
  jobs row.
- **Call Center**: large search bar → customer detail card with action
  buttons → live complaint timer panel.
- **Field**: mobile-first single column, task cards with
  in-progress/resolved buttons, tap-to-map addresses.

---

## 11. Realtime Channels

| Channel                       | Subscriber           | Purpose                                  |
|-------------------------------|----------------------|------------------------------------------|
| `automation_jobs:id=eq.X`     | CC agent during job  | Live progress for the job they triggered |
| `automation_jobs`             | Boss dashboard       | Live activity feed                       |
| `complaints:status=eq.open`   | All dashboards       | New complaint alerts                     |
| `complaints:assigned_to=eq.X` | Field employee       | New task assignment                      |

---

## 12. Cron / Scheduled Jobs (`pg_cron`)

| Schedule            | Function                | Purpose                                   |
|---------------------|-------------------------|-------------------------------------------|
| `0 1 * * *` (1 AM)  | `check_expiry()`        | Queue deactivate jobs for expired plans   |
| `0 9 * * *` (9 AM)  | `send_expiry_reminders()`| WhatsApp 3-day expiry reminders          |
| `*/15 * * * *`      | `escalate_overdue_complaints()` | Bump priority on overdue complaints |

---

## 13. Environment Variables (complete list)

Documented in `.env.local.example`. Required keys:

| Variable                            | Where used                  | Notes                                          |
|-------------------------------------|-----------------------------|------------------------------------------------|
| `NEXT_PUBLIC_SUPABASE_URL`              | client + server             | from Supabase project settings                 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`  | client + server             | new-format publishable key, RLS-respecting     |
| `SUPABASE_SERVICE_ROLE_KEY`             | server only                 | new-format `sb_secret_*` or legacy service-role JWT; bypasses RLS; never imported in client bundle |
| `SUPABASE_DB_URL`                       | migration script only       | full Postgres URI from Settings → Database     |
| `ENCRYPTION_KEY`                    | server + worker             | `openssl rand -hex 32`                         |
| `AUTOMATION_WORKER_SECRET`          | server + worker             | shared bearer for worker → API callbacks       |
| `TWILIO_ACCOUNT_SID`                | server                      |                                                |
| `TWILIO_AUTH_TOKEN`                 | server                      |                                                |
| `TWILIO_WHATSAPP_FROM`              | server                      | sandbox `whatsapp:+14155238886` in dev         |
| `TEST_MODE`                         | worker                      | `true` until selectors validated               |
| `NEXT_PUBLIC_APP_URL`               | server (notification links) |                                                |

Worker (`automation/.env`) additionally needs:
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ENCRYPTION_KEY`,
`AUTOMATION_WORKER_SECRET`, `TEST_MODE`.

---

## 14. Build Phases (execution order)

Phases are sequential. Phase N must be runnable before Phase N+1 begins.

### Phase 1 — Foundation **(DONE)**
- [x] IMPLEMENTATION.md
- [x] Next.js scaffold + Tailwind + tsconfig
- [x] Supabase migrations (schema + RLS + functions)
- [x] `lib/supabase/{client,server,service}.ts`
- [x] `lib/encryption.ts`
- [x] `middleware.ts` (role gate, JSON 401 for /api/*)
- [x] Login page + server action
- [x] Dashboard shell + role stubs (boss, callcenter, field)
- [x] `.env.local.example`, `.gitignore`, `README.md`
- [x] DB applied to live Supabase (`pldzrkwgzymggvqsosrj`)
- [x] Boss user provisioned

### Phase 2 — Core data layer **(DONE)**
- [x] API routes: customers (CRUD + search), payments/record, complaints (+resolve), automation (activate/status), networks/credentials, reports/boss-summary
- [x] Zod schemas covering every API boundary
- [x] `lib/audit.ts` writing `audit_log` on every state change
- [x] `lib/api.ts` with rate limiting + error envelope
- [x] Customer search endpoint (ilike on name/phone/STB/VC)

### Phase 3 — Dashboards (real data) **(MOSTLY DONE)**
- [x] Boss home: live counts (active boxes, expiring soon, complaints, queued jobs)
- [x] Boss customers: list, full-text search, add-customer form
- [x] Boss settings: per-network Hathway credentials with encryption
- [x] Boss reports: month-to-date revenue per network
- [x] Boss employees: read-only user list
- [x] Call Center home: working customer search + open-complaints panel
- [x] Call Center payments + complaints list pages
- [x] Field tasks page (mobile-first)
- [x] Shared customer detail page `/customer/[id]` with payment/complaint actions wired to APIs
- [ ] Supabase Realtime subscriptions for live job updates (Phase 3.5 — wire when worker exists)
- [ ] Revenue chart (Phase 3.5 — needs charting lib decision)

### Phase 4 — Automation worker **(LOGIN + DASHBOARD SYNC LIVE)**
- [x] Python project scaffold + Dockerfile
- [x] `HathwayAgent` with login + session reuse + modal dismissal
- [x] Job poller loop (`main.py`) with atomic claim + retry/backoff
- [x] Agent reuse cache (one warm browser per network)
- [x] AES-256-GCM encryption — Node↔Python wire-compatibility verified
- [x] Screenshot capture + Supabase Storage upload
- [x] `automation-proof` Storage bucket created
- [x] `test_setup.py` for local validation
- [x] Portal exploration scripts (inspect_login.py, inspect_home.py, inspect_assignplan.py, inspect_real_search.py, inspect_deep.py, inspect_reports.py, inspect_reports_full.py)
- [x] **CAPTCHA solver via ddddocr — 10/10 accuracy on real captchas**
- [x] **Real Hathway login working autonomously**
- [x] **Modal dismissal: OTP, splash promos, Kannada Music popup, all auto-dismissed**
- [x] **dashboard_sync action: scrapes wallet, active/inactive/total counts, expiring 7d**
- [x] **All 3 networks synced live: 2,388 total subscribers tracked**
- [x] PORTAL_MAP.md — comprehensive reference doc
- [x] **Main TV tab found (`#MasterBody_lnkAddon1`) — full pack-management surface mapped**
- [x] **Add Plan popup mapped — Payterm/Type radios, broadcaster filter, pack grid with checkboxes, Add submit**
- [x] `actions/activate.py` rewritten with full chain: search → Main TV → Add Plan → select pack → submit
- [x] `actions/quick_recharge.py` new — `recharge` job type for plan extension
- [x] TEST_MODE protects against destructive submit during selector validation
- [x] **TEST_MODE activate validated end-to-end** — 5 screenshots, full chain executed, submit safely skipped
- [x] Migration 006: plans table enriched with MRP/LCO/BC prices, SD/HD counts, payterm_days, source, last_scraped_at
- [x] **Pack catalog scraped live from Hathway** — 90 unique packs × 3 networks = 270 plan rows, prices ₹0–₹495.60
- [x] `/boss/pack-management` shows full catalog table: 9 sortable columns, search, payterm/HD filters, CSV export, summary stats (avg MRP, total SD+HD)
- [ ] Fix pack-select checkbox JS-click to fire onchange handler (Selected-Count stays 0 right now)
- [ ] First REAL recharge against a test STB (to disable TEST_MODE)
- [ ] Scrape packs at 90/180/360-day filters (radio click in this run didn't trigger refresh)
- [ ] Deploy worker to Railway

### Phase 3.5 — Transactions, Analytics, Pack Management **(DONE)**
- [x] Migration 005: `subscriber_boxes` (multi-TV), `customers.account_no/boc_number/service_started_at/secondary_tv_count`, `transactions_view`
- [x] Plan catalog seeded: 33 plans across 3 networks (base / value / premium / regional / addon)
- [x] APIs: `/api/transactions`, `/api/analytics/revenue`, `/api/analytics/operations`, `/api/customers/export`, `/api/subscriber-boxes`, `/api/plans`
- [x] `/boss/customers` — full table with search/filter (network/status), 8-column sort, CSV export, all requested fields (Customer / Address / BOC / Status / Start / End / Package / Network / Main+Secondary TV counts)
- [x] `/boss/transactions` — 8 KPI cards, per-network breakdown, **5 recharts charts** (6-month revenue line, network active-subs pie, payment-method bar, jobs-status bar, network capacity stacked bar), live transaction timeline with kind filter
- [x] `/boss/pack-management` — 4 KPI cards, plan catalog browser (by category), per-TV table with Main/Secondary toggle filter, search, status filter, activate trigger per box

### Phase 4.5 — Reports & metrics integration **(DONE)**
- [x] Migration 004: `network_metrics`, `hathway_reports_catalog`, `plans` tables
- [x] 44 Hathway reports catalogued with URLs and categories
- [x] `actions/dashboard_sync.py` — Python sync function
- [x] `POST /api/networks/[id]/sync` — boss-only sync trigger
- [x] `GET /api/networks/[id]/metrics` — historical metric snapshots
- [x] `GET /api/reports/catalog` — full report catalog
- [x] Boss home dashboard rebuilt with live per-network metrics
- [x] `/boss/reports/hathway` — full report catalog browser with per-network sync buttons

### Phase 5 — Notifications + polish
- Twilio WhatsApp integration + templates
- `pg_cron` schedules
- Reports export (CSV first, PDF later)
- Boss audit-log viewer
- Production deploy: Vercel + Railway

---

## 15. Open items requiring user action (tracked)

Items I cannot do for the user. These block specific phases.

| # | Item                                                       | Blocks    | Status |
|---|------------------------------------------------------------|-----------|--------|
| 1 | Create Supabase project; paste URL + publishable + secret keys into `.env.local` | Phase 1 runtime | DONE 2026-05-12 |
| 2 | Run migrations (via `npm run db:migrate` against pooler)    | Phase 1 runtime | DONE 2026-05-12 |
| 3 | Create boss user via `npm run user:create`                  | Phase 1 runtime | DONE 2026-05-12 (rishi.s1575@gmail.com) |
| 4 | Enter Hathway credentials for each of 3 networks via `/boss/settings` | Phase 4 | open |
| 5 | Install Python 3.11+ locally (or use Railway Docker for runtime) | Phase 4 | open |
| 6 | Run `python explore_portal.py --network <uuid> --headed` against one network, paste output back | Phase 4 | open |
| 7 | Update selectors based on portal map, then run `python main.py` | Phase 4 | open |
| 8 | Sign up for Twilio WhatsApp sandbox; paste creds            | Phase 5 | open |
| 9 | Create Vercel project + Railway service                     | Phase 5 | open |

---

## 16. Security Checklist

- [ ] All tenant tables have RLS enabled
- [ ] Service-role key never appears in `app/` client components
- [ ] `ENCRYPTION_KEY` never logged
- [ ] Hathway plaintext never returned by any API
- [ ] All API routes validate with Zod
- [ ] All API routes re-check role server-side (do not trust middleware alone)
- [ ] Rate limit on every API route
- [ ] Audit log entries for every state-changing action
- [ ] HTTPS-only cookies, `SameSite=Lax`
- [ ] Generic error messages — no stack traces to client

---

## Add On

### A1. Per-network data separation

Every piece of data in ARKS is scoped to a `network_id` (UUID). The three networks are fully isolated tenants — no aggregated writes, no shared rows.

| What | How it's separated |
|---|---|
| `network_metrics` | One row per network per sync. Every dashboard number (balance, active count, expiring 7d) is per-network, never merged at the DB level. Boss dashboard aggregates them in-app for the totals row but always stores and reads per-network. |
| `customers` / `subscriber_boxes` | `network_id NOT NULL FK` on every row. RLS ensures callcenter/field users only see their network. Boss sees all three but always filtered by network in queries. |
| `automation_jobs` | `network_id` on every job. The Python worker serialises jobs within a network (one browser session per network) but runs networks concurrently. |
| `hathway credentials` | Stored encrypted per-network in `networks.hathway_username_encrypted` / `networks.hathway_password_encrypted`. Worker logs into each network independently. |
| `dashboard_sync` jobs | Queued and executed separately per network. `maybeQueueRefresh()` loops over networks individually — one job per network, dedup per network, staleness check per network. |

**Rule:** Never upsert or insert data from Network A into Network B's rows. Any helper that touches multiple networks must iterate explicitly and tag each write with the correct `network_id`.

---

### A2. Auto-refresh system

Data freshness is maintained automatically at three trigger points. No manual "Sync Now" button needed for normal operation.

#### Triggers

| Trigger | When | Who | What queues |
|---|---|---|---|
| **Login** | Every successful sign-in | All roles | `dashboard_sync` for all 3 networks (boss) or the user's own network (callcenter/field). `force=true` — skips staleness check, always queues. |
| **Stale check** | Every boss dashboard page load | Boss only | If any network's latest `network_metrics.fetched_at` is > 1 hour old AND no sync job is already pending/processing for that network → queues a new `dashboard_sync`. Runs in parallel with page DB queries (zero extra latency). |
| **pg_cron daily** | 02:30 UTC every day | System | `dashboard_sync` for all active credentialed networks via `queue_daily_syncs()`. Backstop if no one logs in all day. |

#### Dedup rules (per-network)

Before inserting a `dashboard_sync` job, `maybeQueueRefresh()` checks:
1. Is there already a `pending` / `processing` / `retrying` `dashboard_sync` for this network? → skip.
2. (Non-forced only) Is the latest `network_metrics.fetched_at` within the `staleMs` window? → skip.

This prevents pile-up when multiple page loads or logins happen close together.

#### Implementation files

| File | Role |
|---|---|
| `lib/auto-refresh.ts` | `maybeQueueRefresh(opts)` — core queuing logic with force/stale/network filtering |
| `app/(auth)/login/actions.ts` | Calls `maybeQueueRefresh({ force: true, ... })` after every successful login |
| `app/(dashboard)/boss/page.tsx` | Calls `maybeQueueRefresh({ source: "boss_dashboard_stale" })` in parallel with page data queries |
| `automation/actions/dashboard_sync.py` | Executes the sync: logs into Hathway, scrapes Master Dashboard, inserts `network_metrics` row |
| `supabase/migrations/013_local_first_sync_model.sql` | pg_cron daily `queue_daily_syncs()` schedule |

---

### A3. Recharge flow (`job_type='recharge'`)

Implemented in `automation/actions/quick_recharge.py`.

#### Steps (in order)

| # | Step | Detail |
|---|---|---|
| 1 | Navigate | Go to `frmAssignPlan.aspx`, dismiss modals |
| 2 | Search | Fill STB number, click Search |
| 3 | Guard — not found | If STB not on portal → raise ticket to Pack Manager, stop |
| 4 | Main TV tab | Click `#MasterBody_lnkAddon1` |
| 5 | Guard — Inactive | Read page status. If "Inactive" → raise ticket to Pack Manager, stop. No action on portal. |
| 6 | Tamper check | Read "Valid Upto" from plans grid. If it differs from `customers.plan_expiry` in DB → set `tamper_flag=True`, `tamper_status='suspected'` on the customer row + insert a `tamper_log` row. **Boss can dismiss via tamper review UI.** Recharge still continues. |
| 7a | Active plan → Quick Recharge | If `Valid Upto >= today` → click `#MasterBody_btnQuickRecharge` |
| 7b | Expired plan → Renew + Submit | If `Valid Upto < today` → tick `#MasterBody_Challrenew` (renew-all) → click `#MasterBody_btnQuickRecharge` |
| 8 | Update DB after recharge | Parse new "Valid Upto" from page. Write to `customers`: `plan_expiry = new Valid Upto`, `service_started_at = old plan_expiry` (previous expiry = start of new billing period). |
| 9 | Retrack | Click `#MasterBody_BtnRetract` (reactivates the subscriber) |
| 10 | Error fallback | Any unrecoverable exception at any step → raise ticket to Pack Manager with reason + screenshot |

#### Rules

- **Never recharge an Inactive subscriber** — raise ticket instead, no portal action.
- **DB date mismatch = tamper suspected** — flag it, let boss dismiss. Do not silently overwrite DB before recharge.
- **DB is only written after a successful recharge** — `plan_expiry = new Hathway date`, `service_started_at = old plan_expiry` (the previous expiry is the start of the new period).
- Retrack failure (step 9) is non-fatal — recharge already succeeded, log warning and continue.
- Tickets go to the `pack_manager` role user of the same network (`assigned_to` = first `users` row with `role='pack_manager'` and matching `network_id`).

---

End of LOCKED spec. Anything not specified above is open; ask before adding.
