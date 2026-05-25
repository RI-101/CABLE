/**
 * ARKS DB reset.
 *
 * Drops every ARKS object in `public` schema (CASCADE), then re-applies
 * all migrations + seed via the migration runner.
 *
 * DESTRUCTIVE — only intended for dev/setup. Refuses to run unless
 * `--yes` is passed.
 */

import { spawnSync } from "node:child_process";
import { config } from "dotenv";
import { Client } from "pg";

config({ path: ".env.local" });

const TABLES = [
  "audit_log",
  "notifications",
  "complaints",
  "automation_jobs",
  "payments",
  "customers",
  "users",
  "networks"
];

const FUNCTIONS = [
  "set_updated_at",
  "current_user_role",
  "current_user_network",
  "check_expiry",
  "set_complaint_sla",
  "escalate_overdue_complaints"
];

async function main() {
  if (!process.argv.includes("--yes")) {
    console.error("Refusing to drop without --yes flag.");
    console.error("Usage: npm run db:reset -- --yes");
    process.exit(1);
  }

  const url = process.env.SUPABASE_DB_URL;
  if (!url) {
    console.error("SUPABASE_DB_URL missing in .env.local");
    process.exit(1);
  }

  const client = new Client({
    connectionString: url,
    ssl: { rejectUnauthorized: false }
  });
  await client.connect();
  console.log("→ Dropping ARKS objects…");

  // Drop cron schedules first if pg_cron is installed
  try {
    await client.query(`DELETE FROM cron.job WHERE jobname LIKE 'arks-%'`);
    console.log("  · cleared cron jobs");
  } catch {
    /* pg_cron may not be installed yet */
  }

  for (const t of TABLES) {
    await client.query(`DROP TABLE IF EXISTS public.${t} CASCADE`);
    console.log(`  · dropped table ${t}`);
  }
  for (const f of FUNCTIONS) {
    await client.query(`DROP FUNCTION IF EXISTS public.${f} CASCADE`);
    console.log(`  · dropped function ${f}`);
  }

  await client.end();
  console.log("✓ Reset complete. Re-applying migrations…");
  console.log("");

  const result = spawnSync("npm", ["run", "db:migrate"], {
    stdio: "inherit",
    shell: true
  });
  process.exit(result.status ?? 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
