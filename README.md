# Project ARKS

Automated Recharge & Knowledge System — cable operator management platform
for Sri Mahalakshmi Cable Network, AR Digital Services, and Sri Lakshmi
Cable Network.

> **Read [IMPLEMENTATION.md](./IMPLEMENTATION.md) first.** It is the
> locked specification. All code conforms to it.

---

## Quick start (Phase 1 local dev)

### 1. Prerequisites

- Node.js 20+
- A free Supabase account: <https://supabase.com>
- (Later) Python 3.11+ for the automation worker

### 2. Install dependencies

```bash
npm install
```

### 3. Create a Supabase project

1. Go to <https://supabase.com> → New project.
2. Pick any region close to India (Mumbai recommended).
3. Save the database password somewhere secure.
4. Once provisioned, go to **Settings → API** and copy:
   - Project URL
   - `anon` key
   - `service_role` key (keep secret)

### 4. Configure environment

```bash
cp .env.local.example .env.local
```

Fill in the Supabase values you just copied. Then generate the secrets:

```bash
# Generate ENCRYPTION_KEY
openssl rand -hex 32

# Generate AUTOMATION_WORKER_SECRET
openssl rand -hex 32
```

Paste those into `.env.local`.

### 5. Run database migrations

Open the Supabase SQL editor and run each migration in order:

1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_rls_policies.sql`
3. `supabase/migrations/003_cron_and_functions.sql`

Then run `supabase/seed.sql` to insert the three networks.

### 6. Create your boss user

1. In Supabase → **Authentication → Users → Add user → Create new user**.
2. Enter your email + a strong password. Confirm email immediately (toggle).
3. Copy the new user's UUID.
4. In the SQL editor, run:

```sql
INSERT INTO public.users (id, full_name, role)
VALUES ('<paste UUID here>', 'Your Name', 'boss');
```

### 7. Run the app

```bash
npm run dev
```

Open <http://localhost:3000>, sign in with your email/password.
You should land on `/boss`.

---

## Phase status

See **Section 14** of [IMPLEMENTATION.md](./IMPLEMENTATION.md) for full
phase tracking. Currently shipping: Phase 1 (foundation).

## Open items requiring user action

See **Section 15** of [IMPLEMENTATION.md](./IMPLEMENTATION.md).
