import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Service-role Supabase client — bypasses RLS.
 * SERVER-SIDE ONLY. Never import from a client component.
 *
 * Singleton — constructed once per process, not once per request.
 */
let _client: SupabaseClient | null = null;

export function createServiceClient(): SupabaseClient {
  if (_client) return _client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Supabase service role credentials missing");
  }
  _client = createSupabaseClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  return _client;
}
