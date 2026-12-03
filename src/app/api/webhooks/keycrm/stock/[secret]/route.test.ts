import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SECRET = 's'.repeat(40)

const state = {
  products: new Map<
    number,
    {
      id: number
      sku: string
      slug: string
      quantity: number
      inReserve: number
      keycrmOfferId: number | null
    }
  >(),
  failWrite: false,
}

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn(async () => ({})) }))
vi.mock('@/lib/keycrm/revalidate', () => ({ revalidateNow: vi.fn() }))
vi.mock('@/lib/keycrm/db', () => ({
  pgPool: () => ({}),
  stockTags: (changed: { slug?: string }[]) => [
    'products',
    ...changed.map((c) => `product:${c.slug}`),
  ],
  pgStockStore: () => ({
    withProduct: async (
      ref: { offerId?: number | null; sku?: string | null },
      fn: (p: unknown, tx: unknown) => Promise<unknown>,
    ) => {
      const p =
        [...state.products.values()].find(
          (x) => ref.offerId != null && x.keycrmOfferId === ref.offerId,
        ) ?? [...state.products.values()].find((x) => x.sku === ref.sku)
      if (!p) return null
      return fn(
        { ...p },
        {
          localHold: async () => 0,
          write: async (id: number, patch: { quantity: number; inReserve: number }) => {
            if (state.failWrite) throw new Error('db down')
            Object.assign(state.products.get(id)!, patch)
          },
        },
      )
    },
  }),
}))

const { POST } = await import('./route')
const { revalidateNow } = await import('@/lib/keycrm/revalidate')

const call = (secret: string, body: unknown) =>
  POST(
    new Request(`https://dls.example/api/webhooks/keycrm/stock/${secret}`, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ secret }) },
  )

describe('KeyCRM stock webhook route', () => {
  beforeEach(() => {
    vi.stubEnv('KEYCRM_ENABLED', 'true')
    vi.stubEnv('KEYCRM_API_KEY', 'k')
    vi.stubEnv('KEYCRM_STOCK_WEBHOOK_SECRET', SECRET)
    state.failWrite = false
    state.products = new Map([
      [1, { id: 1, sku: 'FR06-0003', slug: 'fara', quantity: 1, inReserve: 0, keycrmOfferId: 7 }],
    ])
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.clearAllMocks()
  })

  it('right secret → applied, cache dropped, no-store', async () => {
    const res = await call(SECRET, [{ offer_id: 7, sku: 'FR06-0003', in_stock: 1, in_reserve: 1 }])
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(state.products.get(1)).toMatchObject({ quantity: 0, inReserve: 1 })
    expect(revalidateNow).toHaveBeenCalledWith(['products', 'product:fara'])
  })

  it('a repeat of the same body changes nothing and does not drop the cache again', async () => {
    const body = [{ offer_id: 7, sku: 'FR06-0003', in_stock: 1, in_reserve: 1 }]
    await call(SECRET, body)
    vi.mocked(revalidateNow).mockClear()
    const res = await call(SECRET, body)
    expect(res.status).toBe(200)
    expect(revalidateNow).not.toHaveBeenCalled()
  })

  it.each([['wrong'], [`${SECRET}x`], ['']])(
    'wrong secret %j → 404, nothing written',
    async (s) => {
      const res = await call(s, [{ offer_id: 7, sku: 'FR06-0003', in_stock: 0, in_reserve: 0 }])
      expect(res.status).toBe(404)
      expect(state.products.get(1)?.quantity).toBe(1)
    },
  )

  it('KeyCRM switched off → 404 even with the right secret', async () => {
    vi.stubEnv('KEYCRM_ENABLED', 'false')
    const res = await call(SECRET, [{ offer_id: 7, sku: 'FR06-0003', in_stock: 0, in_reserve: 0 }])
    expect(res.status).toBe(404)
  })

  it('unset secret → 404', async () => {
    vi.stubEnv('KEYCRM_STOCK_WEBHOOK_SECRET', '')
    expect((await call('', [])).status).toBe(404)
  })

  it('unknown sku → 2xx, nothing written', async () => {
    const res = await call(SECRET, [{ offer_id: 99, sku: 'NOPE-0001', in_stock: 1, in_reserve: 0 }])
    expect(res.status).toBe(200)
    expect(revalidateNow).not.toHaveBeenCalled()
  })

  it('bad body → 400', async () => {
    expect((await call(SECRET, '{not json')).status).toBe(400)
    expect((await call(SECRET, { foo: 1 })).status).toBe(400)
  })

  it('write failed → 5xx (no 2xx before the write)', async () => {
    state.failWrite = true
    const res = await call(SECRET, [{ offer_id: 7, sku: 'FR06-0003', in_stock: 0, in_reserve: 0 }])
    expect(res.status).toBe(500)
  })
})
