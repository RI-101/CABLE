/**
 * ARKS migration runner.
 *
 * Applies SQL files in `supabase/migrations/` in order, then `seed.sql`.
 * Each file runs in its own transaction. Idempotent for repeat runs:
 * statements use `CREATE TABLE` (will fail if re-run) — re-running is
 * intended to be done against a fresh DB. Use `npm run db:reset` to
 * wipe and re-apply.
 *
 * Connection: reads SUPABASE_DB_URL from .env.local.
 * Get it from Supabase dashboard → Project Settings → Database →
 * Connection String → URI (the one starting `postgresql://`).
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { config } from "dotenv";
import { Client } from "pg";

config({ path: ".env.local" });

const ROOT = process.cwd();
const MIGRATIONS_DIR = join(ROOT, "supabase", "migrations");
const SEED_FILE = join(ROOT, "supabase", "seed.sql");

async function main() {
  const url = process.env.SUPABASE_DB_URL;
  if (!url) {
    console.error("✗ SUPABASE_DB_URL is not set in .env.local");
    console.error("");
    console.error("Get it from your Supabase dashboard:");
    console.error("  Project Settings → Database → Connection String → URI");
    console.error("  (the one starting `postgresql://postgres:...`)");
    process.exit(1);
  }

  const client = new Client({
    connectionString: url,
    ssl: { rejectUnauthorized: false }
  });

  console.log("→ Connecting…");
  await client.connect();
  console.log("✓ Connected");

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const f of files) {
    const path = join(MIGRATIONS_DIR, f);
    const sql = readFileSync(path, "utf8");
    console.log(`→ Applying ${f}…`);
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("COMMIT");
      console.log(`✓ ${f}`);
    } catch (err: unknown) {
      await client.query("ROLLBACK").catch(() => {});
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`✗ ${f} failed: ${msg}`);
      await client.end();
      process.exit(1);
    }
  }

  console.log("→ Applying seed.sql…");
  try {
    const seed = readFileSync(SEED_FILE, "utf8");
    await client.query("BEGIN");
    await client.query(seed);
    await client.query("COMMIT");
    console.log("✓ seed.sql");
  } catch (err: unknown) {
    await client.query("ROLLBACK").catch(() => {});
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`✗ seed.sql failed: ${msg}`);
    await client.end();
    process.exit(1);
  }

  const { rows } = await client.query(
    "SELECT id, name, hathway_account_id FROM public.networks ORDER BY name"
  );
  console.log("");
  console.log("Networks in DB:");
  for (const r of rows) {
    console.log(`  ${r.name.padEnd(34)} ${r.hathway_account_id}  ${r.id}`);
  }

  await client.end();
  console.log("");
  console.log("Done.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
