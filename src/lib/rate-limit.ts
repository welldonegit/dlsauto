/**
 * Minimal in-process rate limiter (STAGE_MONOPAY prompt §8 — order creation is
 * rate-limited per client address). A fixed-window counter per key, held in
 * memory: enough to blunt a burst of orders from one IP without a dependency or
 * shared store. Pure over an injectable `now`, so it is unit-testable.
 */
type Bucket = { count: number; resetAt: number }

const buckets = new Map<string, Bucket>()

/** Returns true if the action is allowed, false if the key is over its limit. */
export function checkRateLimit(
  key: string,
  opts: { limit: number; windowMs: number; now?: number },
): boolean {
  const now = opts.now ?? Date.now()
  const bucket = buckets.get(key)
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + opts.windowMs })
    return true
  }
  if (bucket.count >= opts.limit) return false
  bucket.count += 1
  return true
}

/** Test-only: clear all buckets. */
export function __resetRateLimit(): void {
  buckets.clear()
}
