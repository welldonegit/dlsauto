import type { Pool } from 'pg'
import { describe, expect, it } from 'vitest'

import { applyPause, clearPause, readPause, savePause, type PauseStore } from './price-pause'
import type { PriceChange } from './prices'

function store(initial: Record<string, unknown> = {}) {
  let g: Record<string, unknown> = { items: [], ...initial }
  const writes: { id: number; price: number }[] = []
  const s = {
    findGlobal: async () => g,
    updateGlobal: async (a: { data: Record<string, unknown> }) => {
      g = { ...g, ...a.data }
      return g
    },
    update: async (a: { id: number; data: { price: number } }) => {
      writes.push({ id: a.id, price: a.data.price })
      return {}
    },
  }
  return { s: s as unknown as PauseStore & Parameters<typeof applyPause>[0]['payload'], writes }
}

const change = (id: number, to: number): PriceChange => ({
  productId: id,
  sku: `S-${String(id).padStart(3, '0')}`,
  slug: null,
  offerId: 100 + id,
  from: 1000,
  to,
})
const many = (n: number, to = 2000) => Array.from({ length: n }, (_, i) => change(i + 1, to))

describe('price pause', () => {
  it('a round over the limit is kept; a later one replaces the list, not adds', async () => {
    const { s } = store()
    expect((await savePause(s, many(51))).first).toBe(true)
    expect((await readPause(s)).items).toHaveLength(51)
    expect((await savePause(s, many(60, 2100))).first).toBe(false)
    const st = await readPause(s)
    expect(st.items).toHaveLength(60)
    expect(st.items.every((i) => i.to === 2100)).toBe(true)
  })

  it('a round within the limit drops a stale list', async () => {
    const { s } = store()
    await savePause(s, many(51))
    expect(await clearPause(s)).toBe(true)
    expect((await readPause(s)).items).toEqual([])
    expect(await clearPause(s)).toBe(false)
  })

  it('confirmation writes the list through Payload and empties it', async () => {
    const { s, writes } = store()
    await savePause(s, many(51))
    const pool = {
      query: async (_sql: string, params: unknown[]) => ({
        rows: [{ price: 1000, keycrm_offer_id: 100 + (params[0] as number) }],
      }),
    } as unknown as Pool
    const r = await applyPause({ payload: s, pool }, new Date('2026-12-18T12:00:00Z'))
    expect(r.applied).toHaveLength(51)
    expect(writes).toHaveLength(51)
    expect(writes[0]).toEqual({ id: 1, price: 2000 })
    const st = await readPause(s)
    expect(st.items).toEqual([])
    expect(st.appliedCount).toBe(51)
    expect(st.appliedAt).toBe('2026-12-18T12:00:00.000Z')
  })
})
