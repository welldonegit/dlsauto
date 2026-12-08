import { describe, expect, it, vi } from 'vitest'

import type { getPayloadClient } from '@/lib/payload'

vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }))
vi.mock('@/lib/data', () => ({ TAG: { products: 'products' } }))

const { cancelOrder } = await import('./order-cancel')

type PayloadClient = Awaited<ReturnType<typeof getPayloadClient>>

// An order waiting for its products to be linked in KeyCRM stays `pending`
// (owner 08.12) — the admin «Скасувати замовлення» button must still release it.

describe('cancel an order that waits for a KeyCRM link', () => {
  it('returns the part to sale and marks the order «скасовано»', async () => {
    const queries: { sql: string; params?: unknown[] }[] = []
    const client = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params })
        return { rowCount: 1 }
      }),
      release: vi.fn(),
    }
    const update = vi.fn()
    const payload = {
      findByID: vi.fn(async () => ({
        id: 7,
        status: null,
        syncStatus: 'pending',
        items: [{ product: 42, qty: 1 }],
      })),
      update,
      db: { pool: { connect: async () => client } },
    } as unknown as PayloadClient

    expect(await cancelOrder(payload, 7)).toBe('ok')
    const restore = queries.find((q) => /SET quantity = quantity \+ \$2/.test(q.sql))
    expect(restore?.params).toEqual([42, 1])
    expect(queries.map((q) => q.sql)).toContain('COMMIT')
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'orders', id: 7, data: { status: 'скасовано' } }),
    )
    expect(client.release).toHaveBeenCalled()
  })
})
