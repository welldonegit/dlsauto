import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }))
vi.mock('@/lib/data', async () => ({ TAG: (await import('@/lib/data/revalidate')).TAG }))

import { TAG } from '@/lib/data/revalidate'

import {
  allowedTag,
  INTERNAL_TOKEN_HEADER,
  internalToken,
  requestWebRevalidate,
} from './revalidate'

/**
 * Remote cache drop (worker + maintenance scripts → web). Scripts (seed, Prom
 * import, renumber) write the DB outside Next and must drop every fixed tag;
 * a miss must come back as a reason, never as a throw (the run must not fail).
 */
describe('allowedTag', () => {
  it('accepts every fixed data-layer tag and per-product tags', () => {
    for (const tag of Object.values(TAG)) expect(allowedTag(tag)).toBe(true)
    expect(allowedTag('product:fara-fr06-0001')).toBe(true)
  })
  it('rejects unknown tags', () => {
    expect(allowedTag('anything')).toBe(false)
    expect(allowedTag('product:../x')).toBe(false)
  })
})

describe('requestWebRevalidate', () => {
  const env = { ...process.env }
  afterEach(() => {
    process.env = { ...env }
  })

  it('posts the allowed tags with the internal token to WEB_INTERNAL_URL', async () => {
    process.env.PAYLOAD_SECRET = 's3cret'
    process.env.WEB_INTERNAL_URL = 'http://web:3000/'
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }))
    const res = await requestWebRevalidate(['pages', 'nope', 'products'], fetchImpl)
    expect(res).toEqual({ ok: true, tags: 2 })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://web:3000/api/internal/revalidate')
    expect((init.headers as Record<string, string>)[INTERNAL_TOKEN_HEADER]).toBe(
      internalToken('s3cret'),
    )
    expect(JSON.parse(init.body as string)).toEqual({ tags: ['pages', 'products'] })
  })

  it('returns a reason (no throw) when web is unreachable or refuses', async () => {
    process.env.PAYLOAD_SECRET = 's3cret'
    const down = vi.fn(async () => {
      throw new Error('ECONNREFUSED')
    })
    const r1 = await requestWebRevalidate(['pages'], down)
    expect(r1.ok).toBe(false)
    expect(!r1.ok && r1.reason).toMatch(/unreachable.*ECONNREFUSED/)
    const r2 = await requestWebRevalidate(
      ['pages'],
      vi.fn(async () => new Response(null, { status: 404 })),
    )
    expect(!r2.ok && r2.reason).toMatch(/HTTP 404/)
  })

  it('does not call web without PAYLOAD_SECRET', async () => {
    delete process.env.PAYLOAD_SECRET
    const fetchImpl = vi.fn()
    const res = await requestWebRevalidate(['pages'], fetchImpl)
    expect(res.ok).toBe(false)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
