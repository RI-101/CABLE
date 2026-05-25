/**
 * Idempotently creates the `automation-proof` Storage bucket used by
 * the Python worker to upload screenshot proof of Hathway portal actions.
 *
 * Run: npm run storage:setup
 */

import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

const BUCKET = "automation-proof";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
    process.exit(1);
  }
  const supabase = createClient(url, key);

  const { data: existing, error: listErr } = await supabase.storage.listBuckets();
  if (listErr) {
    console.error("Could not list buckets:", listErr.message);
    process.exit(1);
  }
  if (existing.some((b) => b.name === BUCKET)) {
    console.log(`✓ Bucket "${BUCKET}" already exists`);
    return;
  }

  const { error } = await supabase.storage.createBucket(BUCKET, {
    public: false,
    fileSizeLimit: 10 * 1024 * 1024 // 10MB per screenshot
  });
  if (error) {
    console.error("Could not create bucket:", error.message);
    process.exit(1);
  }
  console.log(`✓ Created bucket "${BUCKET}" (private, 10MB max)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
