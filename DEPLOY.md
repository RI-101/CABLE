# ARKS — Deployment Runbook

End-to-end deploy of the web app (Vercel) + Python worker (Railway).

## Local dev (already working)

```bash
# Web
npm run dev                                    # http://localhost:3000

# Worker (in another shell)
cd automation
.venv/bin/python main.py                       # polls every 10s
```

## Production deploy — first time

### 1. Web → Vercel

```bash
# Install CLI once
npm i -g vercel

cd /Users/rishi/Personal/ARKS
vercel login
vercel link            # creates .vercel/, asks for project name
vercel env add NEXT_PUBLIC_SUPABASE_URL production
vercel env add NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY production
vercel env add SUPABASE_SERVICE_ROLE_KEY production
vercel env add ENCRYPTION_KEY production
vercel env add AUTOMATION_WORKER_SECRET production
vercel env add CRON_SECRET production               # generate: openssl rand -hex 32
vercel env add NEXT_PUBLIC_APP_URL production       # your https://arks.vercel.app

vercel deploy --prod
```

`vercel.json` is already configured — the daily cron at 02:30 UTC will fire `/api/cron/sync-all` automatically.

### 2. Worker → Railway

```bash
# Install CLI once
npm i -g @railway/cli

cd automation
railway login
railway init                                   # creates project
railway up                                     # builds Dockerfile

# Set env vars in Railway dashboard or via CLI:
railway variables set SUPABASE_URL=...
railway variables set SUPABASE_SERVICE_ROLE_KEY=...
railway variables set ENCRYPTION_KEY=...        # MUST match Vercel's
railway variables set AUTOMATION_WORKER_SECRET=...
railway variables set TEST_MODE=true            # keep ON until validated
railway variables set STORAGE_BUCKET=automation-proof
railway variables set POLL_INTERVAL=10
railway variables set MAX_CONCURRENT=3
railway variables set LOG_LEVEL=INFO
```

The worker auto-restarts on Railway and processes jobs from the queue.

### 3. Provision employees

```bash
# Boss (already done):
npm run user:create -- --email boss@example.com --password '<pw>' --name "Rishi S" --role boss

# Call Centre (one per network)
npm run user:create -- --email cc.mahalakshmi@example.com --password '<pw>' \
  --name "Anita K" --role callcenter --network 7248c0b4-be6d-4222-83c4-e715282cb738
npm run user:create -- --email cc.ardigital@example.com --password '<pw>' \
  --name "Priya M" --role callcenter --network 9f555839-4c58-4ffb-9eaf-1bdd6c1de05c
npm run user:create -- --email cc.lakshmi@example.com --password '<pw>' \
  --name "Sneha R" --role callcenter --network 3bfed210-64f9-4924-92f9-3ddb341cd3bf

# Pack Manager (typically one; assign to any network or null for cross-network)
npm run user:create -- --email pm@example.com --password '<pw>' \
  --name "Suresh B" --role pack_manager --network 7248c0b4-be6d-4222-83c4-e715282cb738

# On Field (multiple per network — round-robin auto-assignment)
npm run user:create -- --email field1.mahalakshmi@example.com --password '<pw>' \
  --name "Ravi T" --role field --network 7248c0b4-be6d-4222-83c4-e715282cb738
```

### 4. Validate full flow end-to-end

1. Boss logs in at `https://arks.vercel.app/login` → lands on `/boss`
2. Boss opens `/boss/customers` → clicks **Import Excel** → uploads `ViewCustomer.xls` → reviews mapping → commits
3. Boss opens `/boss/packs` → toggles which packs are actively offered
4. Call Centre logs in → goes to `/callcenter` → searches a customer → raises a complaint OR activation ticket
5. If amount mismatches: Pack Manager gets notified, opens `/packmanager` → reviews → resolves
6. Complaint auto-assigned to On Field → they get notification → open `/onfield/tasks/<id>` → mark resolved
7. Boss watches `/boss/tickets` and `/boss/reports` for the whole flow

### 5. Daily cron + tamper schedule

Already wired:
- `pg_cron` `arks-daily-sync` at 02:30 UTC daily — queues dashboard + report syncs
- `pg_cron` `arks-weekly-tamper` at 03:30 UTC Mondays — runs tamper detection
- Vercel cron `/api/cron/sync-all` at 02:30 UTC as fallback

Boss can also manually run tamper detection at `/boss/reports?tab=tamper`.

## Environment variables — full list

```bash
# Vercel (web)
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...
ENCRYPTION_KEY=<64-hex-char>
AUTOMATION_WORKER_SECRET=<random>
CRON_SECRET=<random>
NEXT_PUBLIC_APP_URL=https://arks.vercel.app

# Railway (worker) — note SUPABASE_URL (no NEXT_PUBLIC_ prefix)
SUPABASE_URL=https://<ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...
ENCRYPTION_KEY=<same as Vercel>
TEST_MODE=true                                  # ← keep true until first real recharge validated
POLL_INTERVAL=10
MAX_CONCURRENT=3
STORAGE_BUCKET=automation-proof
LOG_LEVEL=INFO
```

## Switching worker to production mode

Once you've tested with `TEST_MODE=true` and the screenshots prove the flow:

```bash
railway variables set TEST_MODE=false
railway redeploy
```

Now the worker performs real Hathway actions (recharges, deactivations).

## Monitoring

| Where to look | What you'll see |
|---------------|-----------------|
| `/boss` | Live KPIs across all 3 networks |
| `/boss/tickets` | Every ticket, filterable |
| `/boss/reports?tab=tamper` | Tamper alerts |
| `/boss/reports?tab=live` | Latest Hathway-side numbers |
| Railway logs | Worker activity |
| Vercel logs | Cron + API requests |
| `audit_log` table | Every state change with actor/ip/timestamp |

## Rollback

```bash
# Web
vercel rollback                                # or pin to previous deployment

# Worker
railway rollback                               # picks previous build

# DB migrations are forward-only — reverse manually via SQL if needed
```
