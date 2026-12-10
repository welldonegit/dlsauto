import { beforeEach, describe, expect, it, vi } from 'vitest'

import { __resetRateLimit, checkRateLimit } from '@/lib/rate-limit'
import { __test } from '@/integrations/email'

import {
  type ReviewDeps,
  type ReviewRecord,
  __resetReviewInFlight,
  acceptReview,
  validateReview,
} from './submit'

const T0 = Date.UTC(2026, 11, 10, 12)

function harness(over: Partial<ReviewDeps> = {}) {
  const rows: (ReviewRecord & { id: number; createdAt: number })[] = []
  let clock = T0
  const deps: ReviewDeps = {
    hasRecent: async (text, productId, since) =>
      rows.some(
        (r) => r.text === text && r.product === productId && r.createdAt >= since.getTime(),
      ),
    create: async (data) => {
      rows.push({ ...data, id: rows.length + 1, createdAt: clock })
      return { id: rows.length }
    },
    findProduct: async (id) => (id === 7 ? { name: 'Фара', sku: 'FR06-0002', path: '/p' } : null),
    allow: (key, o) => checkRateLimit(key, { ...o, now: clock }),
    ip: async () => '1.2.3.4',
    notify: vi.fn(async () => undefined),
    log: () => {},
    now: () => clock,
    ...over,
  }
  return { deps, rows, tick: (ms: number) => (clock += ms) }
}

beforeEach(() => {
  __resetRateLimit()
  __resetReviewInFlight()
})

describe('acceptReview', () => {
  it('creates an unpublished review with product and normalised phone, then notifies', async () => {
    const h = harness()
    const res = await acceptReview(
      { author: ' Іван ', rating: 5, text: 'Все супер', phone: '067 123 45 67', productId: 7 },
      h.deps,
    )
    expect(res).toEqual({ ok: true })
    expect(h.rows[0]).toMatchObject({
      author: 'Іван',
      rating: 5,
      text: 'Все супер',
      phone: '+380671234567',
      product: 7,
      published: false,
    })
    expect(h.deps.notify).toHaveBeenCalledOnce()
  })

  it('drops an unknown / hidden product, keeps the review', async () => {
    const h = harness()
    await acceptReview({ author: 'А', rating: 4, text: 'Добре', productId: 99 }, h.deps)
    expect(h.rows[0].product).toBeUndefined()
  })

  it('validates name, rating 1–5, text ≤ 1000 and an optional phone', () => {
    expect(validateReview({ author: '', rating: 5, text: 'x' })).toEqual({
      ok: false,
      error: 'author',
    })
    expect(validateReview({ author: 'А', rating: 0, text: 'x' })).toEqual({
      ok: false,
      error: 'rating',
    })
    expect(validateReview({ author: 'А', rating: 4.5, text: 'x' })).toEqual({
      ok: false,
      error: 'rating',
    })
    expect(validateReview({ author: 'А', rating: 3, text: ' ' })).toEqual({
      ok: false,
      error: 'text',
    })
    expect(validateReview({ author: 'А', rating: 3, text: 'x'.repeat(1001) })).toEqual({
      ok: false,
      error: 'too_long',
    })
    expect(validateReview({ author: 'А', rating: 3, text: 'x', phone: '123' })).toEqual({
      ok: false,
      error: 'phone',
    })
    expect(validateReview({ author: 'А', rating: 3, text: 'x', phone: '' }).ok).toBe(true)
  })

  it('bot trap → success without a record; a repeat → one record', async () => {
    const h = harness()
    expect(
      await acceptReview({ author: 'А', rating: 5, text: 'x', website: 'bot' }, h.deps),
    ).toEqual({ ok: true })
    expect(h.rows).toHaveLength(0)
    await acceptReview({ author: 'А', rating: 5, text: 'Той самий' }, h.deps)
    await acceptReview({ author: 'А', rating: 5, text: 'Той самий' }, h.deps)
    expect(h.rows).toHaveLength(1)
  })

  it('rate limit per IP', async () => {
    const h = harness()
    for (let i = 0; i < 5; i++) {
      expect((await acceptReview({ author: 'А', rating: 5, text: `t${i}` }, h.deps)).ok).toBe(true)
    }
    expect(await acceptReview({ author: 'А', rating: 5, text: 't6' }, h.deps)).toEqual({
      ok: false,
      error: 'rate_limited',
    })
  })

  it('the manager email has the admin link; the log copy hides personal data', () => {
    const d = {
      to: 'm@x',
      id: 3,
      author: 'Іван',
      rating: 4,
      text: 'Текст',
      phone: '+380671234567',
      adminUrl: 'https://x/admin/collections/reviews/3',
    }
    const full = __test.buildReviewText(d)
    expect(full).toContain('https://x/admin/collections/reviews/3')
    expect(full).toContain('+380671234567')
    const log = __test.buildReviewText(d, true)
    expect(log).not.toContain('+380671234567')
    expect(log).not.toContain('Іван')
  })
})
