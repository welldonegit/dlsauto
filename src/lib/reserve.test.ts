import { describe, expect, it } from 'vitest'

import { reserveLines, restoreLines, type ReserveClient } from './reserve'

/**
 * A fake node-postgres client over an in-memory stock map that mirrors the
 * conditional UPDATE + transaction semantics (BEGIN snapshots, ROLLBACK
 * restores, the UPDATE matches a row only while quantity >= qty). Enough to
 * prove the reservation orchestration — the real atomicity is Postgres's single
 * transaction + row lock, exercised by the e2e path (CI has no DB).
 */
function makeDb(initial: Record<string, number>) {
  const stock = new Map(Object.entries(initial))
  const client = (): ReserveClient => {
    let snapshot: Map<string, number> | null = null
    return {
      query: async (sql: string, params?: unknown[]) => {
        if (sql === 'BEGIN') {
          snapshot = new Map(stock)
          return { rowCount: 0 }
        }
        if (sql === 'COMMIT') {
          snapshot = null
          return { rowCount: 0 }
        }
        if (sql === 'ROLLBACK') {
          if (snapshot) {
            stock.clear()
            for (const [k, v] of snapshot) stock.set(k, v)
          }
          snapshot = null
          return { rowCount: 0 }
        }
        const [sku, qty] = params as [string, number]
        const cur = stock.get(sku) ?? 0
        if (cur >= qty) {
          stock.set(sku, cur - qty)
          return { rowCount: 1 }
        }
        return { rowCount: 0 }
      },
    }
  }
  return { stock, client }
}

describe('reserveLines (Р28 atomic reservation)', () => {
  it('reserves a single available part and commits', async () => {
    const db = makeDb({ X: 1 })
    const sold = await reserveLines(db.client(), [{ sku: 'X', qty: 1 }])
    expect(sold).toEqual([])
    expect(db.stock.get('X')).toBe(0)
  })

  it('two buyers racing for the last part — only one wins', async () => {
    const db = makeDb({ X: 1 })
    const first = await reserveLines(db.client(), [{ sku: 'X', qty: 1 }])
    const second = await reserveLines(db.client(), [{ sku: 'X', qty: 1 }])
    expect(first).toEqual([]) // winner
    expect(second).toEqual(['X']) // «Цю деталь щойно забрали»
    expect(db.stock.get('X')).toBe(0) // the loser changed nothing (rolled back)
  })

  it('is all-or-nothing: one gone line rolls back the whole order', async () => {
    const db = makeDb({ A: 1, B: 0 })
    const sold = await reserveLines(db.client(), [
      { sku: 'A', qty: 1 },
      { sku: 'B', qty: 1 },
    ])
    expect(sold).toEqual(['B'])
    expect(db.stock.get('A')).toBe(1) // A restored by the rollback — nothing reserved
    expect(db.stock.get('B')).toBe(0)
  })

  it('respects quantity > 1 and blocks over-reservation', async () => {
    const db = makeDb({ A: 3 })
    expect(await reserveLines(db.client(), [{ sku: 'A', qty: 2 }])).toEqual([])
    expect(db.stock.get('A')).toBe(1)
    // only 1 left — asking for 2 more fails
    expect(await reserveLines(db.client(), [{ sku: 'A', qty: 2 }])).toEqual(['A'])
    expect(db.stock.get('A')).toBe(1)
  })
})

/** A fake tracking quantity + in_reserve by product id, for the restore path. */
type Row = { quantity: number; in_reserve: number }
function makeStockDb(initial: Record<string, Row>) {
  const state = new Map<number, Row>(
    Object.entries(initial).map(([id, v]) => [Number(id), { ...v }]),
  )
  const client = (): ReserveClient => ({
    query: async (sql: string, params?: unknown[]) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rowCount: 0 }
      const [id, qty] = params as [number, number]
      const row = state.get(id)
      if (!row) return { rowCount: 0 }
      row.quantity += qty
      row.in_reserve = Math.max((row.in_reserve ?? 0) - qty, 0)
      return { rowCount: 1 }
    },
  })
  return { state, client }
}

describe('restoreLines (order cancellation — return to sale)', () => {
  it('adds the quantity back and releases the hold', async () => {
    // a part that was reserved: quantity 0, in_reserve 1 (not buyable)
    const db = makeStockDb({ 10: { quantity: 0, in_reserve: 1 } })
    await restoreLines(db.client(), [{ productId: 10, qty: 1 }])
    const row = db.state.get(10)!
    expect(row.quantity).toBe(1) // buyable again
    expect(row.in_reserve).toBe(0)
  })

  it('clamps in_reserve at 0 and restores multi-qty', async () => {
    const db = makeStockDb({ 20: { quantity: 1, in_reserve: 0 } })
    await restoreLines(db.client(), [{ productId: 20, qty: 2 }])
    const row = db.state.get(20)!
    expect(row.quantity).toBe(3)
    expect(row.in_reserve).toBe(0) // never negative
  })
})
