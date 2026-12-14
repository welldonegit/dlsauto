import { describe, expect, it } from 'vitest'

import type { KeycrmClient } from './client'
import { KeycrmError } from './client'
import {
  classifyOffers,
  initialStockDecision,
  keycrmTime,
  readOffersBySku,
  type OfferWithFlags,
} from './new-products'

const offer = (id: number, sku: string, extra: Partial<OfferWithFlags> = {}): OfferWithFlags => ({
  id,
  product_id: id * 10,
  sku,
  ...extra,
})

describe('classifyOffers (ARCH §13)', () => {
  it('one exact offer → link; none → missing', () => {
    const v = classifyOffers(['A-1', 'A-2'], [offer(1, 'A-1')], new Map())
    expect(v).toEqual([
      { sku: 'A-1', kind: 'link', offerId: 1, productId: 10, createdAt: null, stock: null },
      { sku: 'A-2', kind: 'missing' },
    ])
  })
  it('two offers, archived, linked elsewhere, case only → mismatch', () => {
    const v = classifyOffers(
      ['A-1', 'A-2', 'A-3', 'A-4', 'A-5'],
      [
        offer(1, 'A-1'),
        offer(2, ' A-1 '),
        offer(3, 'A-2', { is_archived: true }),
        offer(4, 'A-3'),
        offer(5, 'a-4'),
        offer(6, 'A-5', { product: { id: 60, is_archived: true } }),
      ],
      new Map([[4, 'OTHER-9']]),
    )
    expect(v.map((x) => x.kind)).toEqual([
      'mismatch',
      'mismatch',
      'mismatch',
      'mismatch',
      'mismatch',
    ])
  })
  it('an offer already linked to this same sku is not a mismatch', () => {
    const v = classifyOffers(['A-1'], [offer(1, 'A-1')], new Map([[1, 'A-1']]))
    expect(v[0].kind).toBe('link')
  })
})

describe('readOffersBySku — complete read or «не перевірено»', () => {
  const client = {} as KeycrmClient
  const page = (data: OfferWithFlags[], total: number, current = 1) => ({
    data,
    total,
    current_page: current,
    per_page: 50,
  })

  it('all pages read: offers, nothing unverified', async () => {
    const r = await readOffersBySku(client, ['A-1', 'A-2'], async (_c, q = {}) =>
      q.page === 1 ? page([offer(1, 'A-1')], 2, 1) : page([offer(2, 'A-2')], 2, 2),
    )
    expect(r.offers.map((o) => o.id)).toEqual([1, 2])
    expect(r.unverified).toEqual([])
  })

  it('error, wrong shape, short page → the whole group unverified', async () => {
    const boom = await readOffersBySku(client, ['A-1'], async () => {
      throw new KeycrmError('500')
    })
    expect(boom).toEqual({ offers: [], unverified: ['A-1'] })
    const shape = await readOffersBySku(
      client,
      ['A-1'],
      async () => ({ data: 'x' }) as unknown as ReturnType<typeof page>,
    )
    expect(shape.unverified).toEqual(['A-1'])
    // total says 2, the next page comes back empty — incomplete.
    const short = await readOffersBySku(client, ['A-1'], async (_c, q = {}) =>
      q.page === 1 ? page([offer(1, 'A-1')], 2, 1) : page([], 2, 2),
    )
    expect(short.unverified).toEqual(['A-1'])
    expect(short.offers).toEqual([])
  })

  it('groups of 50: one failing group does not spoil the other', async () => {
    const skus = Array.from({ length: 60 }, (_, i) => `S-${i}`)
    const r = await readOffersBySku(client, skus, async (_c, q = {}) => {
      if (q.skus?.includes('S-55')) throw new KeycrmError('timeout')
      return page([], 0, 1)
    })
    expect(r.unverified).toEqual(skus.slice(50))
  })
})

describe('path Б: initial stock once, only for a card our file made (ARCH §12)', () => {
  it('link verdict carries the card date and the offer stock', () => {
    const [v] = classifyOffers(
      ['A-1'],
      [
        offer(1, 'A-1', {
          quantity: 2,
          in_reserve: 1,
          product: { id: 10, created_at: '2026-12-14 10:00:00' },
        }),
      ],
      new Map(),
    )
    expect(v).toMatchObject({
      createdAt: '2026-12-14 10:00:00',
      stock: { quantity: 2, reserve: 1 },
    })
  })

  it('keycrmTime reads KeyCRM UTC dates and ISO', () => {
    expect(keycrmTime('2026-12-14 10:00:00')).toBe(Date.UTC(2026, 11, 14, 10, 0, 0))
    expect(keycrmTime('2026-12-14T10:00:00Z')).toBe(Date.UTC(2026, 11, 14, 10, 0, 0))
    expect(keycrmTime('')).toBeNull()
    expect(keycrmTime('вчора')).toBeNull()
  })

  const base = {
    lifecycle: 'awaiting_keycrm',
    exportReadAt: new Date(Date.UTC(2026, 11, 14, 9, 0, 0)),
    transfer: false,
    cardCreatedAt: '2026-12-14 09:30:00',
    stock: { quantity: 0, reserve: 0 },
  }
  it('new card after the file, 0 / 0, no transfer yet → write', () => {
    expect(initialStockDecision(base)).toBe('write')
  })
  it('anything else → the KeyCRM stock as it is', () => {
    // not in an issued file
    expect(initialStockDecision({ ...base, exportReadAt: null })).toBe('read')
    // already requested / written once — never again (sold or reserved stays so)
    expect(initialStockDecision({ ...base, transfer: true })).toBe('read')
    // the card existed before the reconcile of the file — someone else's
    expect(initialStockDecision({ ...base, cardCreatedAt: '2026-12-14 08:00:00' })).toBe('read')
    // no date — cannot prove it is ours
    expect(initialStockDecision({ ...base, cardCreatedAt: null })).toBe('read')
    // KeyCRM already has a number (stock or reserve) — kept
    expect(initialStockDecision({ ...base, stock: { quantity: 1, reserve: 0 } })).toBe('read')
    expect(initialStockDecision({ ...base, stock: { quantity: 0, reserve: 1 } })).toBe('read')
    expect(initialStockDecision({ ...base, stock: null })).toBe('read')
    // not awaiting KeyCRM (opened, draft, old product)
    expect(initialStockDecision({ ...base, lifecycle: 'open' })).toBe('read')
    expect(initialStockDecision({ ...base, lifecycle: 'legacy' })).toBe('read')
  })
  it('two minutes of clock difference are tolerated', () => {
    expect(initialStockDecision({ ...base, cardCreatedAt: '2026-12-14 08:59:00' })).toBe('write')
    expect(initialStockDecision({ ...base, cardCreatedAt: '2026-12-14 08:57:00' })).toBe('read')
  })
})
