import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Order gate (owner 08.12, DEV_CONTEXT §6): an order goes to KeyCRM only when
// every product in it is linked (keycrmOfferId). Otherwise it waits untouched —
// still pending (so still a local hold), no attempt counted, no error written.

type Item = { product: Record<string, unknown>; qty: number; price: number }
type OrderDoc = {
  id: number
  number: string
  status: string | null
  syncStatus: 'pending' | 'failed'
  syncAttempts: number
  updatedAt: string
  createdAt: string
  items: Item[]
}

const product = (id: number, sku: string, keycrmOfferId: number | null) => ({
  id,
  sku,
  name: `Part ${sku}`,
  price: 100,
  photos: [],
  keycrmOfferId,
})

const order = (id: number, items: Item[]): OrderDoc => ({
  id,
  number: `DLS-${id}`,
  status: null,
  syncStatus: 'pending',
  syncAttempts: 0,
  updatedAt: '2026-12-08T10:00:00.000Z',
  createdAt: '2026-12-08T10:00:00.000Z',
  items,
})

let orders: OrderDoc[] = []
const update = vi.fn()
const poolQuery = vi.fn()
const fakePayload = {
  find: vi.fn(async ({ page = 1 }: { page?: number }) => ({
    docs: page === 1 ? orders : [],
    hasNextPage: false,
  })),
  update,
  db: { pool: { query: poolQuery, connect: vi.fn() } },
}
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => fakePayload }))
vi.mock('@/lib/keycrm/revalidate', () => ({ revalidateFromWorker: vi.fn() }))

const syncOrder = vi.fn(async () => ({ ok: true as const, keycrmId: 1, duplicate: false }))
vi.mock('@/integrations/keycrm', async (orig) => ({
  ...(await orig<typeof import('@/integrations/keycrm')>()),
  syncOrder,
}))

const log = vi.fn()
vi.mock('@/integrations/http', async (orig) => ({
  ...(await orig<typeof import('@/integrations/http')>()),
  log,
}))

const fetchSpy = vi.spyOn(globalThis, 'fetch')

const { runKeycrmOrderSync } = await import('./keycrm')
const { LOCAL_HOLD_SQL } = await import('@/lib/keycrm/db')

const sentIds = () =>
  syncOrder.mock.calls.map((c) => (c as unknown[])[1] as { id: number }).map((o) => o.id)

describe('KeyCRM order sync waits until all products of an order are linked', () => {
  beforeEach(() => {
    vi.stubEnv('KEYCRM_ENABLED', 'true')
    vi.stubEnv('KEYCRM_API_KEY', 'k')
    vi.stubEnv('KEYCRM_SOURCE_ID', '5')
    vi.clearAllMocks()
  })
  afterEach(() => vi.unstubAllEnvs())

  const NOW = Date.parse('2026-12-08T12:00:00.000Z')

  it('all products linked → the order is sent', async () => {
    orders = [order(1, [{ product: product(11, 'ACT06-0001', 501), qty: 1, price: 100 }])]
    expect(await runKeycrmOrderSync(NOW)).toEqual({ sent: 1, failed: 0 })
    expect(sentIds()).toEqual([1])
  })

  it('an unlinked product → not sent, no attempt, no error, nothing written; one log line', async () => {
    orders = [order(2, [{ product: product(12, 'FR-0001', null), qty: 1, price: 100 }])]
    expect(await runKeycrmOrderSync(NOW)).toEqual({ sent: 0, failed: 0 })
    expect(syncOrder).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled() // syncAttempts / syncError / syncStatus untouched
    expect(poolQuery).not.toHaveBeenCalled() // product numbers untouched
    expect(fetchSpy).not.toHaveBeenCalled()
    const lines = log.mock.calls.map((c) => String(c[2]))
    const wait = lines.filter((l) => /wait until all their products are linked/.test(l))
    expect(wait).toEqual([
      'order sync: 1 order(s) wait until all their products are linked in KeyCRM',
    ])
    expect(lines.join('\n')).not.toContain('DLS-2')
  })

  it('…and so it stays a local hold: the hold counts every pending/failed live order', () => {
    expect(LOCAL_HOLD_SQL).toMatch(/sync_status, 'pending'\) IN \('pending', 'failed'\)/)
  })

  it('a mixed order (one linked, one not) → not sent', async () => {
    orders = [
      order(3, [
        { product: product(13, 'ACT06-0002', 502), qty: 1, price: 100 },
        { product: product(14, 'FR-0002', null), qty: 1, price: 100 },
      ]),
    ]
    expect(await runKeycrmOrderSync(NOW)).toEqual({ sent: 0, failed: 0 })
    expect(syncOrder).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('waiting orders do not block linked ones; once linked the waiting one goes too', async () => {
    const unlinked = product(15, 'FR-0003', null)
    orders = [
      order(4, [{ product: unlinked, qty: 1, price: 100 }]),
      order(5, [{ product: product(16, 'ACT06-0003', 503), qty: 1, price: 100 }]),
    ]
    await runKeycrmOrderSync(NOW)
    expect(sentIds()).toEqual([5])

    syncOrder.mockClear()
    orders = [orders[0]]
    unlinked.keycrmOfferId = 504 // keycrm:link-ids / the new-products job linked it
    expect(await runKeycrmOrderSync(NOW)).toEqual({ sent: 1, failed: 0 })
    expect(sentIds()).toEqual([4])
  })
})
