# ARKS — Project Context

> Living document. Update this whenever architecture, stack, or key decisions change.
> Last updated: 2026-05-25

---

## What is ARKS

**ARKS = Automated Recharge & Knowledge System.**
Multi-tenant cable operator management platform that:
- Unifies three Hathway operator accounts under one web app
- Automates the legacy Hathway Connect partner portal (ASP.NET WebForms) via headless browser
- Provides role-based dashboards for Boss, Call Center, Field Employee, and Pack Manager

Owner: Sri Mahalakshmi Cable Network / AR Digital Services / Sri Lakshmi Cable Network (all owned by the same person — Rishi)

Supabase project: `pldzrkwgzymggvqsosrj`
Production URL (target): `https://arks.vercel.app`

---

## Three Networks (Tenants)

| Name                          | Hathway Account ID | Supabase UUID                          |
|-------------------------------|--------------------|----------------------------------------|
| Sri Mahalakshmi Cable Network | 1339024711         | `7248c0b4-be6d-4222-83c4-e715282cb738` |
| AR Digital Services           | 1339023985         | `9f555839-4c58-4ffb-9eaf-1bdd6c1de05c` |
| Sri Lakshmi Cable Network     | 1339045637         | `3bfed210-64f9-4924-92f9-3ddb341cd3bf` |

All three networks are fully isolated tenants. No cross-network data mixing.
Total subscribers tracked: ~2,388 across all 3 networks.

Boss user: `rishi.s1575@gmail.com`

---

## Four Roles

| Role           | Scope              | Primary UI                           |
|----------------|--------------------|--------------------------------------|
| `boss`         | All networks       | Desktop analytics + management       |
| `callcenter`   | One network        | Desktop customer search + actions    |
| `field`        | One network        | Mobile-first task list               |
| `pack_manager` | One network        | Pack review + ticket resolution      |

---

## Locked Technology Stack

| Layer           | Choice                                                         |
|-----------------|----------------------------------------------------------------|
| Web framework   | Next.js 14.2.35 (App Router, TypeScript strict)                |
| Styling         | Tailwind CSS 3.4.x + shadcn/ui (Radix primitives)              |
| DB              | Supabase Postgres (free tier), project `pldzrkwgzymggvqsosrj`  |
| Auth            | Supabase Auth — email+password only, 8h session                |
| Server data     | `@supabase/ssr` (cookie-based SSR client)                      |
| Validation      | Zod on every API boundary                                      |
| Automation      | Python 3.11 + Playwright (Chromium, headless)                  |
| Job queue       | Postgres table `automation_jobs`, polled every 10s             |
| Scheduling      | Supabase `pg_cron` + Vercel cron at `/api/cron/sync-all`       |
| Notifications   | Twilio WhatsApp (sandbox in dev)                               |
| Encryption      | AES-256-GCM (Node `crypto`), key from env only                 |
| Web hosting     | Vercel                                                         |
| Worker hosting  | Railway (Docker)                                               |
| Storage         | Supabase Storage bucket `automation-proof` for screenshots     |
| Realtime        | Supabase Realtime (Postgres changes) for job + complaint updates |
| Charts          | Recharts (5 charts on `/boss/transactions`)                    |

**Non-negotiables**: no plaintext credentials at rest; no client-side service-role key; no raw SQL string concatenation; RLS on every tenant table.

---

## Repository Layout

```
arks/
├── IMPLEMENTATION.md            # locked spec — source of truth
├── DEPLOY.md                    # deploy runbook
├── context.md                   # this file
├── task.md                      # task tracker
├── middleware.ts                 # route-level role gate
├── app/
│   ├── (auth)/login/            # login page + server action
│   ├── (dashboard)/
│   │   ├── boss/                # boss dashboards
│   │   │   ├── page.tsx         # home — live KPIs from 3 networks
│   │   │   ├── customers/       # customer list + import + search
│   │   │   ├── employees/       # employee list
│   │   │   ├── pack-management/ # pack catalog browser (scraped from Hathway)
│   │   │   ├── packs/           # active pack toggles
│   │   │   ├── reports/         # reports hub, hathway sync, data viewer
│   │   │   ├── settings/        # per-network Hathway credentials
│   │   │   ├── tickets/         # all tickets view
│   │   │   └── transactions/    # 8 KPI cards + 5 recharts charts
│   │   ├── callcenter/          # callcenter dashboards
│   │   │   ├── page.tsx         # search + open complaints
│   │   │   ├── complaints/      # complaint list
│   │   │   ├── customers/       # customer list
│   │   │   ├── payments/        # payment list
│   │   │   └── tickets/         # CC ticket view
│   │   ├── field/               # legacy field stubs
│   │   ├── onfield/             # active field role pages
│   │   │   ├── page.tsx
│   │   │   ├── customers/
│   │   │   ├── tasks/[id]/      # task detail + actions
│   │   │   └── tickets/
│   │   ├── packmanager/         # pack manager pages
│   │   │   ├── page.tsx
│   │   │   └── tickets/[id]/    # ticket resolution form
│   │   └── customer/[id]/       # shared customer detail page
│   └── api/
│       ├── admin/               # employee CRUD, sync-now/status
│       ├── analytics/           # revenue + operations
│       ├── automation/          # activate, deactivate, status
│       ├── complaints/          # CRUD + resolve
│       ├── cron/sync-all/       # Vercel cron entrypoint
│       ├── customers/           # CRUD, search, export, import
│       ├── networks/            # credentials, metrics, sync
│       ├── notifications/       # unread count
│       ├── packs/               # active packs
│       ├── payments/record      # record payment
│       ├── plans/               # plan catalog
│       ├── report-runs/         # report execution log
│       ├── reports/             # boss-summary, catalog
│       ├── subscriber-boxes/    # multi-TV boxes
│       ├── tamper/              # tamper detection + run
│       ├── tickets/             # ticket CRUD
│       └── transactions/        # transaction log
├── components/
│   ├── ui/                      # shadcn primitives
│   ├── dashboard/               # shared: StatsCard, NetworkSelector, etc.
│   ├── boss/                    # boss-specific: RevenueChart, etc.
│   ├── callcenter/              # CC-specific: CustomerSearchBar, etc.
│   └── field/                   # field: TaskCard, CustomerDetailMobile
├── lib/
│   ├── supabase/{client,server,service}.ts
│   ├── api.ts                   # rate limiting + error envelope
│   ├── audit.ts                 # audit_log writes
│   ├── auth.ts                  # session + role helpers
│   ├── auto-refresh.ts          # maybeQueueRefresh() — dedup sync queuing
│   ├── customer-lifecycle.ts    # lifecycle helpers
│   ├── encryption.ts            # AES-256-GCM helpers
│   ├── rate-limit.ts            # per-user limiter (100 req/min)
│   ├── tickets.ts               # ticket helpers
│   ├── utils.ts
│   └── validation.ts            # shared Zod schemas
├── supabase/
│   ├── migrations/              # 001 → 015 (applied to live DB)
│   └── seed.sql
├── automation/                  # Python worker (Railway)
│   ├── main.py                  # queue poller loop (10s interval)
│   ├── hathway_agent.py         # browser session manager
│   ├── actions/
│   │   ├── login.py
│   │   ├── activate.py          # full plan-add chain
│   │   ├── quick_recharge.py    # extend current plan
│   │   ├── dashboard_sync.py    # scrape wallet + counts
│   │   └── customer_master_sync.py
│   ├── utils/
│   │   ├── captcha.py           # ddddocr CAPTCHA solver (10/10 accuracy)
│   │   ├── encryption.py        # AES-256-GCM (Node-compatible)
│   │   ├── logger.py
│   │   ├── retry.py
│   │   ├── screenshot.py
│   │   ├── storage.py           # Supabase Storage upload
│   │   └── supabase_client.py
│   └── inspect_*.py             # exploration/debugging scripts
└── scripts/
    ├── create-user.ts           # provision users via CLI
    ├── db-migrate.ts            # run migrations
    ├── db-reset.ts
    ├── import-mahalakshmi.ts    # one-off import script
    └── setup-storage.ts         # create Storage bucket
```

---

## Database Schema (15 Migrations Applied)

### Tables

| Table                   | Purpose                                              | RLS Strategy                               |
|-------------------------|------------------------------------------------------|--------------------------------------------|
| `networks`              | 3 tenant accounts + encrypted Hathway creds          | Boss-only read; no client write            |
| `users`                 | App users — extends `auth.users` with role/network   | Self read; boss full                       |
| `customers`             | End customers (cable subscribers)                    | Boss all; CC/Field scoped to network_id    |
| `subscriber_boxes`      | Multi-TV boxes per customer                          | Same as customers                          |
| `payments`              | Payment records, trigger automation                  | Boss all; CC own-network                   |
| `automation_jobs`       | Queue of pending Hathway portal actions              | Boss all; CC own-network; worker via service-role |
| `complaints`            | Customer complaints + SLA timer                      | Boss all; CC own-network; Field assigned   |
| `notifications`         | Outbound message log                                 | Boss all; CC own-network                   |
| `audit_log`             | Every state change (who/what/when/ip)                | Boss read-only                             |
| `network_metrics`       | Historical metric snapshots per network              | Boss read                                  |
| `hathway_reports_catalog` | 44 catalogued Hathway report URLs                  | Boss read                                  |
| `plans`                 | Pack catalog (90 packs × 3 networks = 270 rows)      | Boss all; CC/Field read                    |
| `packs`                 | Active pack offerings                                | Boss all                                   |
| `tamper_log`            | Tamper detection events                              | Boss read                                  |
| `tickets`               | Internal operational tickets                         | Role-scoped                                |

### Key enums
- `users.role`: `boss` | `callcenter` | `field` | `pack_manager`
- `customers.status`: `active` | `inactive` | `suspended` | `expired`
- `automation_jobs.job_type`: `activate` | `recharge` | `dashboard_sync` | `plan_sync`
- `automation_jobs.status`: `pending` | `processing` | `completed` | `failed` | `retrying`
- `complaints.priority`: `low` | `normal` | `high` | `urgent`

### pg_cron schedules
| Schedule               | Job                        | Purpose                               |
|------------------------|----------------------------|---------------------------------------|
| `0 1 * * *`            | `check_expiry()`           | Expire overdue plans                  |
| `0 9 * * *`            | `send_expiry_reminders()`  | 3-day WhatsApp reminders              |
| `*/15 * * * *`         | `escalate_overdue_complaints()` | Bump priority                    |
| `30 2 * * *`           | `queue_daily_syncs()`      | Daily dashboard sync backstop         |
| `30 3 * * 1`           | Weekly tamper detection    | Tamper sweep Mondays                  |

---

## Authentication & Authorization

- Supabase Auth, email+password only. Session TTL 8 hours.
- `middleware.ts` gates every non-static route by role.

| Path prefix              | Required role                |
|--------------------------|------------------------------|
| `/boss/*`                | `boss`                       |
| `/callcenter/*`          | `callcenter` or `boss`       |
| `/field/*`               | `field` or `boss`            |
| `/onfield/*`             | `field` or `boss`            |
| `/packmanager/*`         | `pack_manager` or `boss`     |
| `/api/automation/*`      | `callcenter` or `boss`       |
| `/api/reports/*`         | `boss`                       |

---

## Encryption

**AES-256-GCM.** Key from env var `ENCRYPTION_KEY` (32 bytes, hex-encoded).
Stored format: `base64(iv):base64(authTag):base64(ciphertext)`
Implemented identically in Node (`lib/encryption.ts`) and Python (`automation/utils/encryption.py`).
Hathway plaintext credentials never leave the worker process.

---

## Python Automation Worker

### What works today
- Real Hathway login via ddddocr CAPTCHA solver (10/10 accuracy on real captchas)
- All modal dismissal: OTP dialog, splash promos, Kannada Music popup, Update Customer Details
- `dashboard_sync` — scrapes wallet balance, active/inactive/total counts, expiring-7d from Hathway Master Dashboard
- All 3 networks synced live
- `activate.py` — full chain: search → Main TV tab → Add Plan popup → select pack → submit (TEST_MODE protects against real submit)
- `quick_recharge.py` — extend current plan: Quick Recharge button flow
- TEST_MODE validate end-to-end: 5 screenshots captured, full chain executed, submit safely skipped

### Still in TEST_MODE
Worker is currently running with `TEST_MODE=true`. The first real recharge against a test STB is needed to flip this to `false`.

### Worker lifecycle
```
loop:
  fetch up to 5 pending jobs
  atomic claim (UPDATE WHERE status='pending' RETURNING rows)
  decrypt creds, get/reuse HathwayAgent for network
  execute job
  upload screenshot to Supabase Storage
  update job status + result
  if failed and attempts < max: status='retrying', scheduled_at=NOW()+backoff
  sleep 10
```

### Agent reuse
One `HathwayAgent` per network, kept warm < 9 minutes (Hathway session TTL is ~10 min). Re-login on "session expired" detection.

---

## Hathway Portal Key Selectors

### Login (`partners.hathway-connect.com/Login.aspx`)
- `#txtUsername`, `#txtPassword`, `#txtcaptcha`, `#imgCaptcha`, `#ibtLogIn`
- CAPTCHA: 6 italic green digits, solved by `ddddocr`

### Post-login
- Domain shifts to `hathway-connect.com` (no `partners.` prefix)
- Versioned path: `/hathway{N}/Transaction/` where N varies per session
- Splash skip: `goto Home.aspx`
- OTP modal: dismiss via `#btnOtpCancel` on every page load

### Pack Management (`frmAssignPlan.aspx`)
- Search input: `#MasterBody_txtSearchParam`
- Search submit: `#MasterBody_btnSearch`
- Main TV tab: `#MasterBody_lnkAddon1`
- Quick Recharge: `#MasterBody_btnQuickRecharge`
- Add Plan popup: `#MasterBody_btnOpenAddPopup`
- Pack grid: `#MasterBody_pnlnewlangrd`
- Broadcaster filter: `#MasterBody_ddlBC`
- Filter apply: `#MasterBody_btnsearchfilter2`
- Submit activation: `#MasterBody_btnAddPlan`
- Retrack: `#MasterBody_BtnRetract`
- Renew all: `#MasterBody_Challrenew`

---

## Auto-Refresh System

Data freshness maintained at three trigger points:
1. **Login** — queues `dashboard_sync` for all networks (boss) or own network (others), `force=true`
2. **Boss page load** — queues sync if any network's `network_metrics.fetched_at` > 1 hour ago
3. **pg_cron daily at 02:30 UTC** — backstop via `queue_daily_syncs()`

Dedup: skips if a `pending`/`processing`/`retrying` `dashboard_sync` already exists for that network.
Implemented in `lib/auto-refresh.ts`.

---

## Payment → Activation Flow (Canonical)

1. CC user submits payment form
2. `POST /api/payments/record` — one DB transaction: insert payment + automation_job (type=`activate`) + audit_log
3. Frontend subscribes to Supabase Realtime for `automation_jobs:id=eq.<job_id>`
4. Python worker picks up within 10s, runs Hathway agent, uploads screenshot
5. Frontend reflects completion; WhatsApp notification fires on `status='completed'`

---

## Recharge Flow (`job_type='recharge'`)

1. Navigate to `frmAssignPlan.aspx`
2. Search STB → Main TV tab
3. Guard: STB not found → raise ticket to pack_manager, stop
4. Guard: Inactive → raise ticket to pack_manager, stop
5. Tamper check: compare Hathway "Valid Upto" vs `customers.plan_expiry`. Mismatch → set `tamper_flag=True` + insert `tamper_log`. Recharge continues.
6. If Active: Quick Recharge. If Expired: tick `#MasterBody_Challrenew` then Quick Recharge
7. DB update: `plan_expiry = new Valid Upto`, `service_started_at = old plan_expiry`
8. Retrack (`#MasterBody_BtnRetract`)
9. Any failure → raise ticket to pack_manager with screenshot

---

## Environment Variables

| Variable                            | Where                 | Notes                                  |
|-------------------------------------|-----------------------|----------------------------------------|
| `NEXT_PUBLIC_SUPABASE_URL`          | client + server       | Supabase project URL                   |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | client + server    | RLS-respecting anon key                |
| `SUPABASE_SERVICE_ROLE_KEY`         | server only           | Bypasses RLS; never in client bundle   |
| `SUPABASE_DB_URL`                   | migration script only | Full Postgres URI                      |
| `ENCRYPTION_KEY`                    | server + worker       | `openssl rand -hex 32`                 |
| `AUTOMATION_WORKER_SECRET`          | server + worker       | Shared bearer for worker callbacks     |
| `CRON_SECRET`                       | server                | Protects `/api/cron/sync-all`          |
| `NEXT_PUBLIC_APP_URL`               | server                | App base URL                           |
| `TWILIO_ACCOUNT_SID`                | server                |                                        |
| `TWILIO_AUTH_TOKEN`                 | server                |                                        |
| `TWILIO_WHATSAPP_FROM`              | server                | Sandbox: `whatsapp:+14155238886`       |
| `TEST_MODE`                         | worker                | `true` until first real recharge done  |
| `POLL_INTERVAL`                     | worker                | `10` (seconds)                         |
| `MAX_CONCURRENT`                    | worker                | `3`                                    |
| `STORAGE_BUCKET`                    | worker                | `automation-proof`                     |

---

## UI Design Tokens

```
bg:         #0A0A0F
surface:    #12121A
border:     #1E1E2E
accent:     #6366F1
success:    #10B981
warning:    #F59E0B
danger:     #EF4444
text:       #F8F8FF
text-muted: #94A3B8
```

Fonts: Geist Sans (UI), Geist Mono (STB numbers, account IDs, monetary values).

---

## Deployment

| Service  | Host    | Status      | How to deploy                  |
|----------|---------|-------------|--------------------------------|
| Web app  | Vercel  | Not yet deployed | `vercel deploy --prod`    |
| Worker   | Railway | Not yet deployed | `railway up` from `automation/` |

See [DEPLOY.md](./DEPLOY.md) for full runbook.

Current state: dev server working locally (`npm run dev`), production build clean.

---

## Open Items Requiring User Action

| # | Item                                                                 | Status        |
|---|----------------------------------------------------------------------|---------------|
| 1 | Enter Hathway credentials for each network via `/boss/settings`      | open          |
| 2 | First REAL recharge against a test STB to disable TEST_MODE          | open          |
| 3 | Deploy web app to Vercel                                             | open          |
| 4 | Deploy worker to Railway                                             | open          |
| 5 | Sign up for Twilio WhatsApp sandbox; paste creds                     | open          |
| 6 | Provision callcenter/field employees via `npm run user:create`       | open          |
