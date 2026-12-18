import type { Pool } from 'pg'
import { describe, expect, it } from 'vitest'

import {
  applyPriceChanges,
  decideRound,
  diffPrices,
  keycrmPrice,
  PRICE_PAUSE_LIMIT,
  PriceRound,
  type LinkedProduct,
  type PriceChange,
  type PriceWriter,
} from './prices'

const linked = (list: LinkedProduct[]) => new Map(list.map((p) => [p.offerId, p]))
const P = (id: number, offerId: number, price: number, sku = `S-${id}`): LinkedProduct => ({
  id,
  sku,
  slug: `s-${id}`,
  price,
  offerId,
})

describe('keycrmPrice', () => {
  it('takes a whole number > 0', () => {
    expect(keycrmPrice(1400)).toEqual({ ok: true, price: 1400 })
    expect(keycrmPrice('550')).toEqual({ ok: true, price: 550 })
  })
  it('skips ≤ 0, empty and with kopecks', () => {
    expect(keycrmPrice(0)).toEqual({ ok: false, reason: 'not_positive' })
    expect(keycrmPrice(-5)).toEqual({ ok: false, reason: 'not_positive' })
    expect(keycrmPrice(null)).toEqual({ ok: false, reason: 'not_positive' })
    expect(keycrmPrice('')).toEqual({ ok: false, reason: 'not_positive' })
    expect(keycrmPrice(1499.5)).toEqual({ ok: false, reason: 'fractional' })
  })
})

describe('diffPrices', () => {
  const site = linked([P(1, 101, 1000), P(2, 102, 2000), P(3, 103, 3000)])

  it('matches by offer id only; an unlinked offer is ignored', () => {
    const d = diffPrices(
      [
        { id: 101, sku: 'S-1', price: 1100 },
        { id: 999, sku: 'S-2', price: 1 }, // the sku of product 2, another offer
      ],
      site,
    )
    expect(d.changes).toEqual([
      { productId: 1, sku: 'S-1', slug: 's-1', offerId: 101, from: 1000, to: 1100 },
    ])
    expect(d.skipped).toEqual([])
  })

  it('does not count an equal price as a change', () => {
    const d = diffPrices([{ id: 102, sku: 'S-2', price: 2000 }], site)
    expect(d.changes).toEqual([])
    expect(d.same).toEqual([2])
  })

  it('skips an archived offer and a bad price', () => {
    const d = diffPrices(
      [
        { id: 101, sku: 'S-1', price: 1100, archived: true },
        { id: 102, sku: 'S-2', price: 0 },
        { id: 103, sku: 'S-3', price: 2999.99 },
      ],
      site,
    )
    expect(d.changes).toEqual([])
    expect(d.skipped.map((s) => [s.productId, s.reason])).toEqual([
      [1, 'archived'],
      [2, 'not_positive'],
      [3, 'fractional'],
    ])
  })
})

describe('PriceRound', () => {
  const site = linked([P(1, 101, 1000)])

  it('keeps one change per product, the latest read winning', () => {
    const r = new PriceRound()
    r.add(diffPrices([{ id: 101, sku: 'S-1', price: 1100 }], site))
    r.add(diffPrices([{ id: 101, sku: 'S-1', price: 1200 }], site))
    expect(r.take().changes.map((c) => c.to)).toEqual([1200])
    expect(r.size).toBe(0)
  })

  it('a later equal price cancels an earlier change', () => {
    const r = new PriceRound()
    r.add(diffPrices([{ id: 101, sku: 'S-1', price: 1100 }], site))
    r.add(diffPrices([{ id: 101, sku: 'S-1', price: 1000 }], site))
    expect(r.take().changes).toEqual([])
  })
})

describe('decideRound', () => {
  it('pauses only above the limit', () => {
    expect(PRICE_PAUSE_LIMIT).toBe(50)
    expect(decideRound(0)).toBe('none')
    expect(decideRound(50)).toBe('apply')
    expect(decideRound(51)).toBe('pause')
  })
})

describe('applyPriceChanges', () => {
  const change = (id: number, to: number, offerId = 100 + id): PriceChange => ({
    productId: id,
    sku: `S-${id}`,
    slug: `s-${id}`,
    offerId,
    from: 1000,
    to,
  })

  function fakes(db: Record<number, { price: number; keycrm_offer_id: number | null }>) {
    const writes: { id: number; price: number }[] = []
    const pool = {
      query: async (_sql: string, params: unknown[]) => {
        const row = db[params[0] as number]
        return { rows: row ? [row] : [] }
      },
    } as unknown as Pool
    const payload = {
      update: async (a: { id: number; data: { price: number } }) => {
        writes.push({ id: a.id, price: a.data.price })
        return {}
      },
    } as unknown as PriceWriter
    return { pool, payload, writes }
  }

  it('writes through Payload only what still differs and is still linked', async () => {
    const f = fakes({
      1: { price: 1000, keycrm_offer_id: 101 },
      2: { price: 1500, keycrm_offer_id: 102 }, // already the target
      3: { price: 1000, keycrm_offer_id: 555 }, // re-linked meanwhile
    })
    const r = await applyPriceChanges(f, [change(1, 1100), change(2, 1500), change(3, 1300)])
    expect(f.writes).toEqual([{ id: 1, price: 1100 }])
    expect(r.applied.map((c) => c.productId)).toEqual([1])
    expect(r.skipped).toBe(2)
  })
})
