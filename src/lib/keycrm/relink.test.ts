import type { Pool } from 'pg'
import { describe, expect, it, vi } from 'vitest'

import type {
  KeycrmClient,
  OfferWithFlags,
  ProductStock,
  StockPatch,
  StockStore,
} from '@/integrations/keycrm'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

const { reconcileChunk } = await import('./relink')

/**
 * Re-link by sku in the 30-min reconcile (owner 14.12) with a fake KeyCRM and
 * a fake database. Case 14.12: the card the file made (offer 795) was deleted
 * in KeyCRM and the file imported again (offer 798, stock 0).
 */

type P = ProductStock & { keycrmProductId: number | null }

function world(
  products: P[],
  offers: OfferWithFlags[],
  stocks: { id: number; sku: string; quantity: number; reserve: number }[],
) {
  const sql: string[] = []
  const pool = {
    query: vi.fn(async (text: string, params: unknown[] = []) => {
      sql.push(text)
      if (text.includes('SELECT id, sku, keycrm_offer_id FROM products')) {
        const skus = params[0] as string[]
        return {
          rows: products
            .filter((p) => skus.includes(p.sku) && p.keycrmOfferId != null)
            .map((p) => ({ id: p.id, sku: p.sku, keycrm_offer_id: p.keycrmOfferId })),
        }
      }
      if (text.includes('SELECT keycrm_offer_id, sku FROM products')) {
        const ids = params[0] as number[]
        return {
          rows: products
            .filter((p) => p.keycrmOfferId != null && ids.includes(p.keycrmOfferId))
            .map((p) => ({ keycrm_offer_id: String(p.keycrmOfferId), sku: p.sku })),
        }
      }
      if (text.includes('UPDATE products SET keycrm_offer_id')) {
        const [id, offerId, productId, from] = params as number[]
        const p = products.find((x) => x.id === id && x.keycrmOfferId === from)
        if (!p) return { rows: [], rowCount: 0 }
        p.keycrmOfferId = offerId
        p.keycrmProductId = productId
        return { rows: [], rowCount: 1 }
      }
      throw new Error(`unexpected SQL: ${text}`)
    }),
  }
  const store: StockStore = {
    async withProduct(ref, fn) {
      const p =
        (ref.offerId != null && products.find((x) => x.keycrmOfferId === ref.offerId)) ||
        (ref.sku ? products.find((x) => x.sku === ref.sku) : undefined)
      if (!p) return null
      return fn(
        { ...p },
        {
          localHold: async () => 0,
          write: async (_id: number, patch: StockPatch) => {
            p.quantity = patch.quantity
            p.inReserve = patch.inReserve
            if (patch.keycrmOfferId != null) p.keycrmOfferId = patch.keycrmOfferId
            if (patch.lifecycle) p.lifecycle = patch.lifecycle
            if (patch.keycrmIssue !== undefined) p.keycrmIssue = patch.keycrmIssue
          },
        },
      )
    },
  }
  const get = vi.fn(
    async (path: string, q?: { filter?: { sku?: string; offers_sku?: string } }) => {
      if (path === '/offers/stocks') {
        const want = (q?.filter?.offers_sku ?? '').split(',')
        const data = stocks.filter((s) => want.includes(s.sku))
        return { data, total: data.length, current_page: 1, per_page: 50 }
      }
      if (path === '/offers') {
        const want = (q?.filter?.sku ?? '').split(',')
        const data = offers.filter((o) => want.includes((o.sku ?? '').trim()))
        return { data, total: data.length, current_page: 1, per_page: 50 }
      }
      throw new Error(`unexpected GET ${path}`)
    },
  )
  const put = vi.fn()
  const post = vi.fn()
  const client = { get, put, post } as unknown as KeycrmClient
  return { deps: { client, pool: pool as unknown as Pool, store }, get, put, post, sql }
}

const product = (over: Partial<P> & Pick<P, 'id' | 'sku'>): P => ({
  quantity: 3,
  inReserve: 0,
  keycrmOfferId: null,
  keycrmProductId: null,
  lifecycle: 'open',
  keycrmIssue: null,
  ...over,
})
const card = (id: number, sku: string, extra: Partial<OfferWithFlags> = {}): OfferWithFlags => ({
  id,
  product_id: id * 10,
  sku,
  product: { id: id * 10, created_at: '2026-12-14 12:00:00' },
  ...extra,
})

describe('reconcile: re-link by sku (owner 14.12)', () => {
  it('the card was replaced → new ids, stock taken from KeyCRM, nothing written to KeyCRM', async () => {
    const a = product({ id: 1, sku: 'FR06-0125', keycrmOfferId: 795, keycrmProductId: 7950 })
    const w = world(
      [a],
      [card(798, 'FR06-0125')],
      [{ id: 798, sku: 'FR06-0125', quantity: 0, reserve: 0 }],
    )
    const r = await reconcileChunk(w.deps, ['FR06-0125'])
    expect(r.relinked).toEqual(['FR06-0125'])
    expect(a).toMatchObject({
      keycrmOfferId: 798,
      keycrmProductId: 7980,
      quantity: 0,
      inReserve: 0,
    })
    expect(r.result.changed.map((c) => c.sku)).toEqual(['FR06-0125'])
    // No initial stock again: no KeyCRM write, no transfer row.
    expect(w.put).not.toHaveBeenCalled()
    expect(w.post).not.toHaveBeenCalled()
    expect(w.sql.some((s) => s.includes('keycrm_transfers'))).toBe(false)
    // Not a «розбіжність».
    expect(a.keycrmIssue).toBeNull()
  })

  it('a linked product still awaiting KeyCRM is re-linked and opened by the KeyCRM stock', async () => {
    const a = product({
      id: 2,
      sku: 'FR06-0126',
      keycrmOfferId: 796,
      lifecycle: 'awaiting_keycrm',
      keycrmIssue: 'no_stock',
      quantity: 0,
    })
    const w = world(
      [a],
      [card(799, 'FR06-0126')],
      [{ id: 799, sku: 'FR06-0126', quantity: 2, reserve: 0 }],
    )
    await reconcileChunk(w.deps, ['FR06-0126'])
    expect(a).toMatchObject({
      keycrmOfferId: 799,
      quantity: 2,
      lifecycle: 'open',
      keycrmIssue: null,
    })
    expect(w.put).not.toHaveBeenCalled()
  })

  it('the old card still answered in stocks: its row is left out after the re-link', async () => {
    const a = product({ id: 3, sku: 'X-1', keycrmOfferId: 795 })
    const w = world(
      [a],
      [card(798, 'X-1')],
      [
        { id: 795, sku: 'X-1', quantity: 3, reserve: 0 },
        { id: 798, sku: 'X-1', quantity: 0, reserve: 0 },
      ],
    )
    // `/offers` (the card list) knows only 798; stocks still lists 795.
    await reconcileChunk(w.deps, ['X-1'])
    expect(a).toMatchObject({ keycrmOfferId: 798, quantity: 0 })
  })

  it('two cards with the sku → conflict: ids unchanged', async () => {
    const a = product({ id: 4, sku: 'TWO', keycrmOfferId: 795 })
    const w = world(
      [a],
      [card(798, 'TWO'), card(801, 'TWO')],
      [
        { id: 798, sku: 'TWO', quantity: 0, reserve: 0 },
        { id: 801, sku: 'TWO', quantity: 0, reserve: 0 },
      ],
    )
    const r = await reconcileChunk(w.deps, ['TWO'])
    expect(r.relinked).toEqual([])
    expect(a.keycrmOfferId).toBe(795)
    expect(a.keycrmIssue).toBeNull()
  })

  it('archived card, case only, no card at all → ids unchanged', async () => {
    const ps = [
      product({ id: 5, sku: 'ARCH', keycrmOfferId: 1 }),
      product({ id: 6, sku: 'CASE', keycrmOfferId: 2 }),
      product({ id: 7, sku: 'GONE', keycrmOfferId: 3 }),
    ]
    const w = world(ps, [card(11, 'ARCH', { is_archived: true }), card(12, 'case')], [])
    const r = await reconcileChunk(w.deps, ['ARCH', 'CASE', 'GONE'])
    expect(r.relinked).toEqual([])
    expect(ps.map((p) => p.keycrmOfferId)).toEqual([1, 2, 3])
  })

  it('stored id matches → no card read, stock as before', async () => {
    const a = product({ id: 8, sku: 'SAME', keycrmOfferId: 501, quantity: 1 })
    const w = world([a], [card(501, 'SAME')], [{ id: 501, sku: 'SAME', quantity: 2, reserve: 1 }])
    const r = await reconcileChunk(w.deps, ['SAME'])
    expect(r.relinked).toEqual([])
    expect(w.get.mock.calls.map((c) => c[0])).toEqual(['/offers/stocks'])
    expect(a).toMatchObject({ keycrmOfferId: 501, quantity: 1, inReserve: 1 })
    expect(w.sql.some((s) => s.includes('UPDATE products SET keycrm_offer_id'))).toBe(false)
  })
})
