# ARKS automation worker

Python + Playwright queue worker that drives the Hathway Connect partner
portal. Polls `automation_jobs` in Supabase, executes activate /
deactivate / plan-change actions, and writes back results + screenshot
proof.

> Read `IMPLEMENTATION.md` §8 in the project root before changing anything.

## Local setup

```bash
cd automation

# Python 3.11+ required
python3 -m venv .venv
source .venv/bin/activate

pip install -r requirements.txt
playwright install chromium

cp .env.example .env
# Open .env and fill in:
#   SUPABASE_URL                   = same as Next.js
#   SUPABASE_SERVICE_ROLE_KEY      = same as Next.js
#   ENCRYPTION_KEY                 = MUST match Next.js exactly (or decrypt fails)
#   AUTOMATION_WORKER_SECRET       = same as Next.js
#   TEST_MODE                      = true (until selectors validated)
```

## Run the worker

```bash
python main.py
```

The worker polls every 10s. Logs to stdout. Stop with Ctrl-C.

## Run portal exploration

Required ONCE per network before real activations work. Run from the
boss /settings UI you've already entered Hathway credentials for the
network you want to explore.

```bash
# Find the network UUID — e.g. from IMPLEMENTATION.md or:
#   Sri Mahalakshmi   = 7248c0b4-be6d-4222-83c4-e715282cb738
#   AR Digital        = 9f555839-4c58-4ffb-9eaf-1bdd6c1de05c
#   Sri Lakshmi       = 3bfed210-64f9-4924-92f9-3ddb341cd3bf

python explore_portal.py --network 7248c0b4-be6d-4222-83c4-e715282cb738 --headed
```

`--headed` shows the browser so you can watch what's happening. Drop it
in production / when sure.

The output is a JSON file `portal_map_<ref>_<timestamp>.json` plus
screenshots in `./screenshots/`. Send the JSON back to update the
selectors in `actions/`.

## Storage bucket

The worker uploads screenshots to a Supabase Storage bucket called
`automation-proof`. Create it first by running from the project root:

```bash
npm run storage:setup
```

## Deploying to Railway

The included `Dockerfile` builds on `mcr.microsoft.com/playwright/python`.

```bash
# After installing Railway CLI:
cd automation
railway init
railway up
# Then add the env vars on the Railway dashboard.
```

## File map

```
main.py              ← entry point: queue poller loop
explore_portal.py    ← one-off portal explorer (run for each network)
hathway_agent.py     ← per-network browser session (login + navigation)
actions/
  login.py           ← log into partners.hathway-connect.com
  activate.py        ← search STB → click Activate
  deactivate.py      ← search STB → click Deactivate
  plan_change.py     ← (stub) change subscription plan
utils/
  encryption.py      ← AES-256-GCM, wire-compatible with Node
  supabase_client.py ← service-role Supabase singleton
  storage.py         ← upload screenshots, return signed URL
  retry.py           ← exponential backoff for failed jobs
  screenshot.py      ← consistent screenshot naming
  logger.py          ← stdout logger
```
