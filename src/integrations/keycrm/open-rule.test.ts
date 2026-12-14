import { describe, expect, it } from 'vitest'

import {
  applyStockRows,
  openDecision,
  type ProductStock,
  type StockPatch,
  type StockStore,
} from './stock-rule'

/** Batch 26, ARCH §2.4: opening a new product by the stock rule. */
function store(products: ProductStock[]) {
  const state = new Map(products.map((p) => [p.id, { ...p }]))
  const writes: (StockPatch & { id: number })[] = []
  const s: StockStore = {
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
            const cur = state.get(id)!
            Object.assign(cur, {
              quantity: patch.quantity,
              inReserve: patch.inReserve,
              ...(patch.keycrmOfferId != null ? { keycrmOfferId: patch.keycrmOfferId } : {}),
              ...(patch.lifecycle ? { lifecycle: patch.lifecycle } : {}),
              ...(patch.keycrmIssue !== undefined ? { keycrmIssue: patch.keycrmIssue } : {}),
            })
          },
        },
      )
    },
  }
  return { s, state, writes }
}

const awaiting = (over: Partial<ProductStock> = {}): ProductStock => ({
  id: 1,
  sku: 'FR06-0200',
  quantity: 1,
  inReserve: 0,
  keycrmOfferId: 77,
  lifecycle: 'awaiting_keycrm',
  keycrmIssue: null,
  ...over,
})

describe('openDecision', () => {
  it('old products and drafts: never', () => {
    expect(openDecision({ lifecycle: 'legacy' }, true, 5)).toEqual({})
    expect(openDecision({ lifecycle: undefined }, true, 5)).toEqual({})
    expect(openDecision({ lifecycle: 'draft' }, true, 5)).toEqual({})
    expect(openDecision({ lifecycle: 'open' }, true, 0)).toEqual({})
  })
  it('awaiting, not linked: nothing yet', () => {
    expect(openDecision({ lifecycle: 'awaiting_keycrm' }, false, 5)).toEqual({})
  })
  it('awaiting, linked, stock > 0: open, reason cleared (В15)', () => {
    expect(openDecision({ lifecycle: 'awaiting_keycrm' }, true, 1)).toEqual({
      lifecycle: 'open',
      keycrmIssue: null,
    })
    expect(
      openDecision({ lifecycle: 'awaiting_keycrm', keycrmIssue: 'manual_stock_check' }, true, 2),
    ).toEqual({ lifecycle: 'open', keycrmIssue: null })
  })
  it('awaiting, linked, 0: «немає залишку», an existing reason kept', () => {
    expect(openDecision({ lifecycle: 'awaiting_keycrm' }, true, 0)).toEqual({
      keycrmIssue: 'no_stock',
    })
    expect(
      openDecision({ lifecycle: 'awaiting_keycrm', keycrmIssue: 'no_stock' }, true, 0),
    ).toEqual({})
    expect(
      openDecision({ lifecycle: 'awaiting_keycrm', keycrmIssue: 'manual_stock_check' }, true, 0),
    ).toEqual({})
  })
})

describe('applyStockRows — new products (batch 26)', () => {
  it('linked with stock > 0 → opened, reported', async () => {
    const { s, state } = store([awaiting()])
    const r = await applyStockRows(s, [
      { offer_id: 77, sku: 'FR06-0200', in_stock: 1, in_reserve: 0 },
    ])
    expect(r.opened.map((o) => o.sku)).toEqual(['FR06-0200'])
    expect(state.get(1)?.lifecycle).toBe('open')
  })

  it('0 → stays awaiting with «немає залишку»; a later webhook with stock opens it', async () => {
    const { s, state } = store([awaiting()])
    const r0 = await applyStockRows(s, [
      { offer_id: 77, sku: 'FR06-0200', in_stock: 0, in_reserve: 0 },
    ])
    expect(r0.noStock).toEqual(['FR06-0200'])
    expect(state.get(1)).toMatchObject({ lifecycle: 'awaiting_keycrm', keycrmIssue: 'no_stock' })
    // The same zero again: nothing to write.
    const again = await applyStockRows(s, [
      { offer_id: 77, sku: 'FR06-0200', in_stock: 0, in_reserve: 0 },
    ])
    expect(again.unchanged).toBe(1)
    const r1 = await applyStockRows(s, [
      { offer_id: 77, sku: 'FR06-0200', in_stock: 1, in_reserve: 0 },
    ])
    expect(r1.opened).toHaveLength(1)
    expect(state.get(1)).toMatchObject({ lifecycle: 'open', keycrmIssue: null })
  })

  it('reserved in KeyCRM (available 0) does not open', async () => {
    const { s, state } = store([awaiting()])
    await applyStockRows(s, [{ offer_id: 77, sku: 'FR06-0200', in_stock: 1, in_reserve: 1 }])
    expect(state.get(1)?.lifecycle).toBe('awaiting_keycrm')
  })

  it('not linked yet: the webhook links by sku and opens with stock', async () => {
    const { s, state } = store([awaiting({ keycrmOfferId: null })])
    const r = await applyStockRows(s, [
      { offer_id: 9, sku: 'FR06-0200', in_stock: 2, in_reserve: 0 },
    ])
    expect(state.get(1)).toMatchObject({ keycrmOfferId: 9, lifecycle: 'open' })
    expect(r.opened).toHaveLength(1)
  })

  it('«розбіжність»: neither linked nor opened by a webhook', async () => {
    const { s, state, writes } = store([awaiting({ keycrmOfferId: null, keycrmIssue: 'mismatch' })])
    await applyStockRows(s, [{ offer_id: 9, sku: 'FR06-0200', in_stock: 2, in_reserve: 0 }])
    expect(writes).toEqual([])
    expect(state.get(1)).toMatchObject({ keycrmOfferId: null, lifecycle: 'awaiting_keycrm' })
  })

  it('opening touches only the life cycle of this product; old products as before', async () => {
    const { s, state, writes } = store([
      awaiting(),
      { id: 2, sku: 'OLD-1', quantity: 1, inReserve: 0, keycrmOfferId: 5 },
    ])
    await applyStockRows(s, [
      { offer_id: 5, sku: 'OLD-1', in_stock: 0, in_reserve: 0 },
      { offer_id: 77, sku: 'FR06-0200', in_stock: 1, in_reserve: 0 },
    ])
    expect(writes.find((w) => w.id === 2)).toEqual({ id: 2, quantity: 0, inReserve: 0 })
    expect(state.get(2)?.lifecycle).toBeUndefined()
  })
})
