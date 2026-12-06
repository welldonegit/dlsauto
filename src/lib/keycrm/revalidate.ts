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

const KNOWN_TAGS: ReadonlySet<string> = new Set(Object.values(TAG))

/**
 * Tags that may be dropped from outside: the fixed data-layer tags (`TAG`) plus
 * per-product pages. The worker sends only product tags; the maintenance scripts
 * (seed, Prom import, renumber — they write the DB outside Next) send every
 * fixed tag, because a seed touches pages, settings and references too.
 */
export function allowedTag(tag: string): boolean {
  return KNOWN_TAGS.has(tag) || /^product:[\w-]{1,200}$/.test(tag)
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

export type RemoteRevalidateResult = { ok: true; tags: number } | { ok: false; reason: string }

/**
 * Ask the web process to drop cache tags (`POST /api/internal/revalidate` on
 * `WEB_INTERNAL_URL`). Never throws — returns why it did not happen.
 */
export async function requestWebRevalidate(
  tags: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<RemoteRevalidateResult> {
  const send = tags.filter(allowedTag)
  if (!send.length) return { ok: true, tags: 0 }
  const token = internalToken()
  if (!token) return { ok: false, reason: 'PAYLOAD_SECRET is not set' }
  const url = `${webInternalUrl()}/api/internal/revalidate`
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [INTERNAL_TOKEN_HEADER]: token },
      body: JSON.stringify({ tags: send }),
      signal: AbortSignal.timeout(5_000),
    })
    if (!res.ok) return { ok: false, reason: `${url} → HTTP ${res.status}` }
    return { ok: true, tags: send.length }
  } catch (err) {
    return {
      ok: false,
      reason: `${url} unreachable (${err instanceof Error ? err.message : String(err)})`,
    }
  }
}

export function webInternalUrl(): string {
  return (process.env.WEB_INTERNAL_URL || 'http://localhost:3000').replace(/\/+$/, '')
}

/** From the worker: ask the web process. Never throws (a miss = stale until next change). */
export async function revalidateFromWorker(tags: string[]): Promise<void> {
  if (!tags.length) return
  const res = await requestWebRevalidate(tags)
  if (!res.ok) log('keycrm', 'warn', `internal revalidate: ${res.reason}`)
}
