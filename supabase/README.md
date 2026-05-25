# Supabase migrations

Apply in order via the Supabase SQL editor:

1. `migrations/001_initial_schema.sql` — tables, indexes, generic triggers
2. `migrations/002_rls_policies.sql` — RLS + helper functions
3. `migrations/003_cron_and_functions.sql` — pg_cron schedules + SLA logic
4. `seed.sql` — inserts the three networks (no credentials)

After migrations:

1. Create your boss user in **Auth → Users → Add user**.
2. Run:
   ```sql
   INSERT INTO public.users (id, full_name, role)
   VALUES ('<auth user uuid>', 'Your Name', 'boss');
   ```
3. Log in at `/login`.

## Enabling pg_cron

Supabase free tier: enable from **Database → Extensions → pg_cron**.
If `pg_cron` is unavailable on your plan, comment out the
`SELECT cron.schedule(...)` calls in `003` and run the same functions
from a Vercel Cron route instead.
