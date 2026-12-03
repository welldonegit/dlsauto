/**
 * Stage 6 §4 — reservations without double counting. An in-memory site (products,
 * orders, the checkout reserve, the cancel/restore) plus a fake KeyCRM that
 * reserves on order create and can fire its stock webhook at any moment. The
 * site side uses the real rule (stock-rule.ts) and the real sync (sync.ts).
 */
import { describe, expect, it } from 'vitest'

import { availability } from '@/lib/rules/availability'

import type { KeycrmClient } from './client'
import { KeycrmError } from './client'
import { decideOrderPatch, parseOrderWebhook } from './webhook'
import { applyStockRows, type ProductStock, type StockStore } from './stock-rule'
import { syncOrder, type OrderSyncStore } from './sync'

type Order = {
  id: number
  number: string
  items: { productId: number; sku: string; qty: number; price: number }[]
  syncStatus: 'pending' | 'synced' | 'failed'
  status: string | null
  syncAttempts: number
  keycrmId?: string
  keycrmStatusId?: number | null
  keycrmStatusChangedAt?: string | null
}

class World {
  products = new Map<number, ProductStock>()
  orders: Order[] = []
  /** Fake KeyCRM: offer stock by sku, orders by source_uuid. */
  kc = {
    stock: new Map<string, { id: number; in_stock: number; in_reserve: number }>(),
    orders: new Map<string, { id: number; lines: { sku: string; qty: number }[]; group: number }>(),
    nextId: 3000,
    /** Called inside POST /order after KeyCRM reserved, before the response returns. */
    onCreated: null as null | (() => Promise<void>),
    down: false,
  }

  addProduct(id: number, sku: string, qty: number, kcOfferId = id + 100) {
    this.products.set(id, { id, sku, quantity: qty, inReserve: 0, keycrmOfferId: kcOfferId })
    this.kc.stock.set(sku, { id: kcOfferId, in_stock: qty, in_reserve: 0 })
  }

  view(id: number) {
    const p = this.products.get(id)!
    return {
      quantity: p.quantity,
      inReserve: p.inReserve,
      availability: availability({
        status: 'in_stock',
        quantity: p.quantity,
        inReserve: p.inReserve,
      }),
    }
  }

  /** Checkout: the same conditional decrement as reserveLines (Р28). */
  placeOrder(lines: { productId: number; qty: number }[]): Order {
    for (const l of lines) {
      const p = this.products.get(l.productId)!
      if (p.quantity < l.qty) throw new Error('sold')
    }
    for (const l of lines) {
      const p = this.products.get(l.productId)!
      p.quantity -= l.qty
      p.inReserve += l.qty
    }
    const id = this.orders.length + 1
    const order: Order = {
      id,
      number: `DLS-${100000 + id}`,
      items: lines.map((l) => ({ ...l, sku: this.products.get(l.productId)!.sku, price: 100 })),
      syncStatus: 'pending',
      status: null,
      syncAttempts: 0,
    }
    this.orders.push(order)
    return order
  }

  stockStore: StockStore = {
    withProduct: async (ref, fn) => {
      const p =
        [...this.products.values()].find(
          (x) => ref.offerId != null && x.keycrmOfferId === ref.offerId,
        ) ?? [...this.products.values()].find((x) => ref.sku != null && x.sku === ref.sku)
      if (!p) return null
      return fn(
        { ...p },
        {
          localHold: async (pid) =>
            this.orders
              .filter(
                (o) =>
                  o.syncStatus !== 'synced' &&
                  !['скасовано', 'не оплачено'].includes(o.status ?? ''),
              )
              .flatMap((o) => o.items)
              .filter((i) => i.productId === pid)
              .reduce((s, i) => s + i.qty, 0),
          write: async (pid, patch) => {
            const cur = this.products.get(pid)!
            this.products.set(pid, { ...cur, quantity: patch.quantity, inReserve: patch.inReserve })
          },
        },
      )
    },
  }

  orderStore: OrderSyncStore = {
    markSynced: async (id, v) => {
      const o = this.orders.find((x) => x.id === id)!
      o.syncStatus = 'synced'
      o.keycrmId = String(v.keycrmId)
    },
    markError: async (id, v) => {
      const o = this.orders.find((x) => x.id === id)!
      o.syncAttempts = v.attempts
      if (v.failed) o.syncStatus = 'failed'
    },
  }

  /** KeyCRM fires its stock webhook (absolute values) → our handler. */
  async stockWebhook(skus: string[]) {
    const rows = skus.map((sku) => {
      const s = this.kc.stock.get(sku)!
      return { offer_id: s.id, sku, in_stock: s.in_stock, in_reserve: s.in_reserve }
    })
    return applyStockRows(this.stockStore, rows)
  }

  /** Manager cancels in KeyCRM: reserve released, status → group 6. */
  kcCancel(number: string) {
    const o = this.kc.orders.get(number)!
    o.group = 6
    for (const l of o.lines) this.kc.stock.get(l.sku)!.in_reserve -= l.qty
  }

  client: KeycrmClient = {
    post: async <T>(path: string, body: unknown) => {
      if (this.kc.down) throw new KeycrmError('POST /order → 503', { status: 503 })
      if (path !== '/order') throw new Error(`unexpected POST ${path}`)
      const b = body as { source_uuid: string; products: { sku: string; quantity: number }[] }
      if (this.kc.orders.has(b.source_uuid)) {
        throw new KeycrmError('POST /order → 422', {
          status: 422,
          body: { message: 'The source uuid has already been taken.' },
        })
      }
      const id = this.kc.nextId++
      const lines = b.products.map((p) => ({ sku: p.sku, qty: p.quantity }))
      this.kc.orders.set(b.source_uuid, { id, lines, group: 1 })
      for (const l of lines) this.kc.stock.get(l.sku)!.in_reserve += l.qty // reserve on «Новий» (Р80)
      if (this.kc.onCreated) await this.kc.onCreated()
      return { id, source_uuid: b.source_uuid, source_id: 5, status_id: 1 } as T
    },
    get: async <T>(path: string, query?: Record<string, unknown>) => {
      const filter = (query?.filter ?? {}) as Record<string, string>
      if (path === '/order') {
        const o = this.kc.orders.get(filter.source_uuid)
        return {
          data: o
            ? [{ id: o.id, source_uuid: filter.source_uuid, source_id: 5, status_id: 1 }]
            : [],
        } as T
      }
      if (path === '/offers/stocks') {
        const skus = (filter.offers_sku ?? '').split(',')
        return {
          data: skus
            .filter((s) => this.kc.stock.has(s))
            .map((sku) => {
              const s = this.kc.stock.get(sku)!
              return { id: s.id, sku, quantity: s.in_stock, reserve: s.in_reserve }
            }),
        } as T
      }
      throw new Error(`unexpected GET ${path}`)
    },
    put: async () => {
      throw new Error('unexpected PUT')
    },
  }

  sync(order: Order) {
    return syncOrder(
      {
        client: this.client,
        ctx: { sourceId: 5, siteUrl: 'https://x' },
        orders: this.orderStore,
        stock: this.stockStore,
      },
      {
        id: order.id,
        number: order.number,
        createdAt: '2026-12-03T10:00:00Z',
        items: order.items.map((i) => ({ sku: i.sku, price: i.price, qty: i.qty })),
        syncAttempts: order.syncAttempts,
      },
    )
  }
}

describe('§4 reservations: local hold → KeyCRM reserve, never twice', () => {
  it('1 pc → order → sync → webhook: 0 available, «Заброньовано»', async () => {
    const w = new World()
    w.addProduct(1, 'FR06-0003', 1)
    const o = w.placeOrder([{ productId: 1, qty: 1 }])
    expect(w.view(1)).toMatchObject({ quantity: 0, inReserve: 1, availability: 'reserved' })

    await w.sync(o)
    expect(o.syncStatus).toBe('synced')
    expect(w.view(1)).toMatchObject({ quantity: 0, inReserve: 1, availability: 'reserved' })

    await w.stockWebhook(['FR06-0003'])
    expect(w.view(1)).toEqual({ quantity: 0, inReserve: 1, availability: 'reserved' })
  })

  it('2 pcs → order for 1 → sync → webhook: 1 available, in stock', async () => {
    const w = new World()
    w.addProduct(1, 'FR06-0004', 2)
    const o = w.placeOrder([{ productId: 1, qty: 1 }])
    expect(w.view(1)).toMatchObject({ quantity: 1, inReserve: 1 })

    await w.sync(o)
    await w.stockWebhook(['FR06-0004'])
    // in_stock 2 − in_reserve 1 (our order, now KeyCRM's) = 1 — NOT 0.
    expect(w.view(1)).toEqual({ quantity: 1, inReserve: 1, availability: 'in_stock' })
  })

  it('the webhook arrives before the create-order response', async () => {
    const w = new World()
    w.addProduct(1, 'FR06-0005', 1)
    const o = w.placeOrder([{ productId: 1, qty: 1 }])
    const seen: unknown[] = []
    w.kc.onCreated = async () => {
      // KeyCRM reserved and fired the webhook; our order is still `pending`.
      await w.stockWebhook(['FR06-0005'])
      seen.push(w.view(1))
    }
    await w.sync(o)
    // In between: still not buyable (counted once by KeyCRM + once as local hold — safe side).
    expect(seen[0]).toMatchObject({ quantity: 0, availability: 'reserved' })
    // After the response: the re-read replaces the hold with KeyCRM's reserve.
    expect(w.view(1)).toEqual({ quantity: 0, inReserve: 1, availability: 'reserved' })
  })

  it('early webhook with 2 pcs: under-counted only until the post-sync re-read', async () => {
    const w = new World()
    w.addProduct(1, 'FR06-0006', 2)
    const o = w.placeOrder([{ productId: 1, qty: 1 }])
    w.kc.onCreated = async () => {
      await w.stockWebhook(['FR06-0006'])
      expect(w.view(1).quantity).toBe(0) // never more than really available
    }
    await w.sync(o)
    expect(w.view(1)).toEqual({ quantity: 1, inReserve: 1, availability: 'in_stock' })
  })

  it('a webhook about an unsynced order keeps the local hold (KeyCRM down)', async () => {
    const w = new World()
    w.addProduct(1, 'FR06-0007', 1)
    const o = w.placeOrder([{ productId: 1, qty: 1 }])
    w.kc.down = true
    const r = await w.sync(o)
    expect(r.ok).toBe(false)
    expect(o.syncStatus).toBe('pending')
    expect(o.syncAttempts).toBe(1)
    // KeyCRM knows nothing of our order: in_stock 1, in_reserve 0 — still not for sale.
    await w.stockWebhook(['FR06-0007'])
    expect(w.view(1)).toEqual({ quantity: 0, inReserve: 1, availability: 'reserved' })
  })

  it('cancel in KeyCRM: status webhook → «скасовано», stock webhook → back in stock', async () => {
    const w = new World()
    w.addProduct(1, 'FR06-0008', 1)
    const o = w.placeOrder([{ productId: 1, qty: 1 }])
    await w.sync(o)
    await w.stockWebhook(['FR06-0008'])
    expect(w.view(1).availability).toBe('reserved')

    w.kcCancel(o.number)
    const ctx = parseOrderWebhook({
      event: 'order.change_order_status',
      context: {
        id: Number(o.keycrmId),
        source_uuid: o.number,
        status_id: 19,
        status_group_id: 6,
        status_changed_at: '2026-12-03 12:00:00',
      },
    })!
    const patch = decideOrderPatch({ status: o.status, keycrmId: o.keycrmId }, ctx)
    expect(patch).toMatchObject({ status: 'скасовано', keycrmStatusId: 19 })
    // The status webhook does not touch stock (Р19) — the stock webhook does.
    expect(w.view(1).availability).toBe('reserved')
    o.status = patch!.status!
    await w.stockWebhook(['FR06-0008'])
    expect(w.view(1)).toEqual({ quantity: 1, inReserve: 0, availability: 'in_stock' })
  })

  it('a repeat sync after a lost response is idempotent (source_uuid taken)', async () => {
    const w = new World()
    w.addProduct(1, 'FR06-0009', 1)
    const o = w.placeOrder([{ productId: 1, qty: 1 }])
    await w.sync(o)
    const firstId = o.keycrmId
    o.syncStatus = 'pending' // the response "was lost"
    const r = await w.sync(o)
    expect(r).toMatchObject({ ok: true, duplicate: true })
    expect(o.keycrmId).toBe(firstId)
    expect(w.kc.orders.size).toBe(1)
    expect(w.kc.stock.get('FR06-0009')!.in_reserve).toBe(1) // reserved once
    expect(w.view(1)).toMatchObject({ quantity: 0, inReserve: 1 })
  })

  it('a site-cancelled pending order releases its hold for later webhooks', async () => {
    const w = new World()
    w.addProduct(1, 'FR06-0010', 1)
    const o = w.placeOrder([{ productId: 1, qty: 1 }])
    o.status = 'скасовано' // site cancel button (pending only, Р82) + restoreLines
    w.products.get(1)!.quantity = 1
    w.products.get(1)!.inReserve = 0
    await w.stockWebhook(['FR06-0010'])
    expect(w.view(1)).toEqual({ quantity: 1, inReserve: 0, availability: 'in_stock' })
  })
})
