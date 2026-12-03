import { describe, expect, it } from 'vitest'

import { applyStockRows, computeStock, parseStockWebhook, type StockStore } from './stock-rule'
import { decideOrderPatch, parseKeycrmDate, parseOrderWebhook, secretMatches } from './webhook'

describe('secretMatches', () => {
  it('matches only the exact secret', () => {
    expect(secretMatches('s3cret', 's3cret')).toBe(true)
    expect(secretMatches('s3cre', 's3cret')).toBe(false)
    expect(secretMatches('', 's3cret')).toBe(false)
    expect(secretMatches(null, 's3cret')).toBe(false)
  })
  it('an unset secret never matches (route stays 404)', () => {
    expect(secretMatches('', '')).toBe(false)
    expect(secretMatches('x', '')).toBe(false)
  })
})

describe('stock webhook body', () => {
  it('parses the documented array', () => {
    expect(
      parseStockWebhook([{ offer_id: 7, sku: 'FR06-0003', in_stock: 1, in_reserve: 1 }]),
    ).toEqual([{ offer_id: 7, sku: 'FR06-0003', in_stock: 1, in_reserve: 1 }])
  })
  it('rejects a wrong shape', () => {
    expect(parseStockWebhook({ foo: 1 })).toBeNull()
    expect(parseStockWebhook([{ sku: 'A' }])).toBeNull()
    expect(parseStockWebhook([{ in_stock: 1, in_reserve: 0 }])).toBeNull()
  })
})

describe('computeStock', () => {
  it('available = in_stock − in_reserve − local hold, clamped', () => {
    expect(computeStock(2, 1, 0)).toEqual({ quantity: 1, inReserve: 1 })
    expect(computeStock(1, 1, 1)).toEqual({ quantity: 0, inReserve: 2 })
    expect(computeStock(0, 0, 0)).toEqual({ quantity: 0, inReserve: 0 })
    expect(computeStock(-3, 0, 0)).toEqual({ quantity: 0, inReserve: 0 })
  })
})

describe('applyStockRows', () => {
  const mkStore = (products: { id: number; sku: string; keycrmOfferId?: number | null }[]) => {
    const state = new Map(products.map((p) => [p.id, { ...p, quantity: 1, inReserve: 0 }]))
    const writes: unknown[] = []
    const store: StockStore = {
      withProduct: async (ref, fn) => {
        const p =
          [...state.values()].find((x) => ref.offerId != null && x.keycrmOfferId === ref.offerId) ??
          [...state.values()].find((x) => x.sku === ref.sku)
        if (!p) return null
        return fn(
          { ...p },
          {
            localHold: async () => 0,
            write: async (id, patch) => {
              writes.push({ id, ...patch })
              Object.assign(state.get(id)!, patch)
            },
          },
        )
      },
    }
    return { store, state, writes }
  }

  it('unknown sku → reported, not an error', async () => {
    const { store } = mkStore([{ id: 1, sku: 'A' }])
    const r = await applyStockRows(store, [
      { offer_id: 9, sku: 'NOPE', in_stock: 1, in_reserve: 0 },
    ])
    expect(r.unknown).toEqual(['NOPE'])
  })

  it('a repeated webhook is a no-op (absolute values)', async () => {
    const { store, writes } = mkStore([{ id: 1, sku: 'A', keycrmOfferId: 7 }])
    const row = { offer_id: 7, sku: 'A', in_stock: 1, in_reserve: 1 }
    const a = await applyStockRows(store, [row])
    const b = await applyStockRows(store, [row])
    expect(a.changed).toHaveLength(1)
    expect(b.changed).toHaveLength(0)
    expect(writes).toHaveLength(1)
  })

  it('found by sku → the offer id is remembered', async () => {
    const { store, state } = mkStore([{ id: 1, sku: 'A', keycrmOfferId: null }])
    await applyStockRows(store, [{ offer_id: 7, sku: 'A', in_stock: 1, in_reserve: 0 }])
    expect(state.get(1)?.keycrmOfferId).toBe(7)
  })
})

describe('order webhook', () => {
  const ctx = (over: Record<string, unknown> = {}) =>
    parseOrderWebhook({
      event: 'order.change_order_status',
      context: {
        id: 3001,
        source_uuid: 'DLS-100010',
        status_id: 11,
        status_group_id: 4,
        payment_status: 'not_paid',
        status_changed_at: '2026-12-03 12:00:00',
        ...over,
      },
    })!

  it('maps the group and remembers the status time', () => {
    expect(decideOrderPatch({ status: 'нове', keycrmId: '3001' }, ctx())).toEqual({
      status: 'відправлено',
      keycrmStatusId: 11,
      keycrmStatusChangedAt: '2026-12-03T12:00:00.000Z',
    })
  })

  it('a stale retry (older status_changed_at) is ignored', () => {
    const current = {
      status: 'виконано',
      keycrmId: '3001',
      keycrmStatusId: 12,
      keycrmStatusChangedAt: '2026-12-03T13:00:00.000Z',
    }
    expect(decideOrderPatch(current, ctx())).toBeNull()
  })

  it('an exact repeat is ignored', () => {
    const current = {
      status: 'відправлено',
      keycrmId: '3001',
      keycrmStatusId: 11,
      keycrmStatusChangedAt: '2026-12-03T12:00:00.000Z',
    }
    expect(decideOrderPatch(current, ctx())).toBeNull()
  })

  it('paid / overpaid → paid; never downgraded', () => {
    expect(
      decideOrderPatch(
        {
          status: 'відправлено',
          keycrmId: '3001',
          keycrmStatusId: 11,
          keycrmStatusChangedAt: '2026-12-03T12:00:00.000Z',
        },
        ctx({ payment_status: 'paid' }),
      ),
    ).toEqual({ paid: true })
    expect(
      decideOrderPatch(
        {
          paid: true,
          status: 'відправлено',
          keycrmId: '3001',
          keycrmStatusId: 11,
          keycrmStatusChangedAt: '2026-12-03T12:00:00.000Z',
        },
        ctx({ payment_status: 'not_paid' }),
      ),
    ).toBeNull()
  })

  it('fills keycrmId when the webhook beats the create response', () => {
    expect(decideOrderPatch({ status: null }, ctx())).toMatchObject({ keycrmId: '3001' })
  })

  it('a body without ids is rejected', () => {
    expect(parseOrderWebhook({ event: 'x', context: {} })).toBeNull()
    expect(parseOrderWebhook('nope')).toBeNull()
  })

  it('KeyCRM date format is read as UTC', () => {
    expect(parseKeycrmDate('2026-12-03 12:00:00')).toBe(Date.parse('2026-12-03T12:00:00Z'))
    expect(Number.isNaN(parseKeycrmDate(null))).toBe(true)
  })
})
