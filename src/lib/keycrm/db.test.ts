import type { Pool } from 'pg'
import { describe, expect, it, vi } from 'vitest'

import { applyStockRows } from '@/integrations/keycrm'

import { pgStockStore } from './db'

// db.ts only needs cache tag names from the data layer, not Payload itself.
vi.mock('@/lib/data', () => ({ TAG: { products: 'products' }, productTag: (s: string) => s }))

// KeyCRM's `/offers/stocks?filter[offers_sku]=…` may answer more offers than
// asked for (its filter semantics are not documented). That is harmless only if
// each answered row lands on the product whose sku or offer id EQUALS the row's —
// never by substring. These tests pin the lookup SQL to equality.

type Q = { sql: string; params: unknown[] }

function fakePool(): { pool: Pool; queries: Q[] } {
  const queries: Q[] = []
  const client = {
    query: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params })
      return { rows: [], rowCount: 0 }
    },
    release: () => {},
  }
  return { pool: { connect: async () => client } as unknown as Pool, queries }
}

const lookups = (qs: Q[]) => qs.filter((q) => /^\s*SELECT/i.test(q.sql))

describe('stock rows match products by exact sku / offer id', () => {
  it('offer id, then sku, then a previous sku — every lookup is `= $1`, no LIKE', async () => {
    const { pool, queries } = fakePool()
    const res = await applyStockRows(pgStockStore(pool), [
      { offer_id: 7, sku: 'ACT06-0001', in_stock: 1, in_reserve: 0 },
    ])
    expect(res.unknown).toEqual(['ACT06-0001'])
    const sel = lookups(queries)
    expect(sel).toHaveLength(3)
    expect(sel[0].sql).toMatch(/keycrm_offer_id = \$1/)
    expect(sel[0].params).toEqual([7])
    expect(sel[1].sql).toMatch(/WHERE sku = \$1/)
    expect(sel[1].params).toEqual(['ACT06-0001'])
    expect(sel[2].sql).toMatch(/text = \$1/)
    expect(sel[2].params).toEqual(['ACT06-0001'])
    for (const q of sel) expect(q.sql).not.toMatch(/\b(I?LIKE|SIMILAR|position|strpos)\b|~/i)
  })

  it('a row without an offer id looks up by sku only, verbatim (trimmed)', async () => {
    const { pool, queries } = fakePool()
    await applyStockRows(pgStockStore(pool), [{ sku: ' ACT06-0001 ', in_stock: 1, in_reserve: 0 }])
    const sel = lookups(queries)
    expect(sel.map((q) => q.params)).toEqual([['ACT06-0001'], ['ACT06-0001']])
  })
})
