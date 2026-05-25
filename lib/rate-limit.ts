/**
 * Simple per-process LRU rate limiter.
 * 100 requests per 60s window per key.
 *
 * Limitations: in-memory only, resets on cold start, not shared across
 * Vercel serverless instances. Adequate for the current scale; replace
 * with Upstash Redis if multi-instance enforcement is needed.
 */

type Bucket = { count: number; resetAt: number };

const WINDOW_MS = 60_000;
const LIMIT = 100;
const buckets = new Map<string, Bucket>();

export function rateLimit(key: string, limit = LIMIT, windowMs = WINDOW_MS): {
  ok: boolean;
  remaining: number;
  resetAt: number;
} {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt < now) {
    const fresh = { count: 1, resetAt: now + windowMs };
    buckets.set(key, fresh);
    return { ok: true, remaining: limit - 1, resetAt: fresh.resetAt };
  }
  existing.count += 1;
  const ok = existing.count <= limit;
  return { ok, remaining: Math.max(0, limit - existing.count), resetAt: existing.resetAt };
}
