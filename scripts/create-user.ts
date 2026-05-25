/**
 * ARKS user provisioning.
 *
 * Creates a Supabase Auth user AND the corresponding row in public.users
 * with role + network assignment.
 *
 * Usage:
 *   tsx scripts/create-user.ts \
 *     --email <email> \
 *     --password <password> \
 *     --name "Full Name" \
 *     --role boss|callcenter|field \
 *     [--network <network_uuid>]   # required for callcenter/field
 *     [--phone <phone>]
 *
 * Reads SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from .env.local.
 */

import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

type Role = "boss" | "callcenter" | "field";

function parseArgs() {
  const args = process.argv.slice(2);
  const out: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const value = args[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`Flag --${key} requires a value`);
      }
      out[key] = value;
      i++;
    }
  }
  return out;
}

async function main() {
  const args = parseArgs();
  const { email, password, name, role, network, phone } = args;

  if (!email || !password || !name || !role) {
    console.error("Required flags: --email --password --name --role");
    console.error("For callcenter/field, also --network <uuid>");
    process.exit(1);
  }

  if (!["boss", "callcenter", "field"].includes(role)) {
    console.error("--role must be boss | callcenter | field");
    process.exit(1);
  }
  if (role !== "boss" && !network) {
    console.error("--network <uuid> is required for callcenter/field roles");
    process.exit(1);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
    process.exit(1);
  }

  const supabase = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  console.log(`→ Creating auth user for ${email}…`);
  const { data: created, error: createErr } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true
  });
  if (createErr || !created.user) {
    console.error(`✗ Auth user creation failed: ${createErr?.message}`);
    process.exit(1);
  }
  const userId = created.user.id;
  console.log(`✓ Auth user: ${userId}`);

  console.log("→ Inserting into public.users…");
  const insertRow: Record<string, string | null> = {
    id: userId,
    full_name: name,
    role: role as Role,
    network_id: role === "boss" ? null : network!
  };
  if (phone) insertRow.phone = phone;

  const { error: insertErr } = await supabase.from("users").insert(insertRow);
  if (insertErr) {
    console.error(`✗ public.users insert failed: ${insertErr.message}`);
    console.error("Rolling back auth user…");
    await supabase.auth.admin.deleteUser(userId);
    process.exit(1);
  }
  console.log(`✓ public.users row created`);
  console.log("");
  console.log(`User ${email} is now provisioned as ${role}.`);
  console.log(`Sign in at: ${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/login`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
