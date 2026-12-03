/**
 * Cache invalidation after a stock change (ADR 0009: «воркер/роут зобов'язаний
 * звати revalidateTag('products')»). A route handler (webhook) has a request
 * scope and calls `revalidateTag(tag, { expire: 0 })` directly. The worker is a
 * separate process without Next's cache, so it asks the web process through
 * `POST /api/internal/revalidate` (internal network, `WEB_INTERNAL_URL`), signed
 * with a token derived from PAYLOAD_SECRET — no extra secret to manage.
 */
import { createHash, timingSafeEqual } from 'node:crypto'

import { revalidateTag } from 'next/cache'

import { log } from '@/integrations/http'
import { TAG } from '@/lib/data'

export const INTERNAL_TOKEN_HEADER = 'x-dls-internal-token'

export function internalToken(secret = process.env.PAYLOAD_SECRET ?? ''): string {
  return secret
    ? createHash('sha256').update(`dls-internal-revalidate:${secret}`).digest('hex')
    : ''
}

export function internalTokenMatches(given: string | null): boolean {
  const expected = internalToken()
  if (!expected || !given) return false
  const a = createHash('sha256').update(given).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}

/** Only product tags may be dropped from outside (listings + product pages). */
export function allowedTag(tag: string): boolean {
  return tag === TAG.products || /^product:[\w-]{1,200}$/.test(tag)
}

/** In a request scope (route handler). */
export function revalidateNow(tags: string[]): void {
  for (const tag of tags) {
    try {
      revalidateTag(tag, { expire: 0 })
    } catch {
      // outside a request scope — the caller should use revalidateFromWorker
    }
  }
}

/** From the worker: ask the web process. Never throws (a miss = stale until next change). */
export async function revalidateFromWorker(tags: string[]): Promise<void> {
  if (!tags.length) return
  const base = (process.env.WEB_INTERNAL_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
  try {
    const res = await fetch(`${base}/api/internal/revalidate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [INTERNAL_TOKEN_HEADER]: internalToken() },
      body: JSON.stringify({ tags: tags.filter(allowedTag) }),
      signal: AbortSignal.timeout(5_000),
    })
    if (!res.ok) log('keycrm', 'warn', `internal revalidate → ${res.status}`)
  } catch (err) {
    log('keycrm', 'warn', `internal revalidate failed: ${String(err)}`)
  }
}
