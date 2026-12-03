import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SECRET = 'o'.repeat(40)

type Order = {
  id: number
  number: string
  status: string | null
  keycrmId: string | null
  keycrmStatusId: number | null
  keycrmStatusChangedAt: string | null
  payment: { type: string; paid: boolean }
}
const db = { orders: [] as Order[], updates: [] as unknown[] }

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    find: async ({ where }: { where: { or: Record<string, { equals: string }>[] } }) => ({
      docs: db.orders.filter((o) =>
        where.or.some(
          (c) =>
            (c.number && o.number === c.number.equals) ||
            (c.keycrmId && o.keycrmId === c.keycrmId.equals),
        ),
      ),
    }),
    update: async ({ id, data }: { id: number; data: Partial<Order> }) => {
      db.updates.push(data)
      Object.assign(
        db.orders.find((o) => o.id === id)!,
        data,
      )
    },
  })),
}))

const { POST } = await import('./route')

const body = (over: Record<string, unknown> = {}) => ({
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
})

const call = (b: unknown, secret: string | null = SECRET) =>
  POST(
    new Request('https://dls.example/api/webhooks/keycrm/order', {
      method: 'POST',
      headers: secret == null ? {} : { 'X-DLS-Webhook-Secret': secret },
      body: JSON.stringify(b),
    }),
  )

describe('KeyCRM order webhook route', () => {
  beforeEach(() => {
    vi.stubEnv('KEYCRM_ENABLED', 'true')
    vi.stubEnv('KEYCRM_API_KEY', 'k')
    vi.stubEnv('KEYCRM_ORDER_WEBHOOK_SECRET', SECRET)
    db.updates = []
    db.orders = [
      {
        id: 10,
        number: 'DLS-100010',
        status: 'нове',
        keycrmId: '3001',
        keycrmStatusId: 1,
        keycrmStatusChangedAt: '2026-12-03T10:00:00.000Z',
        payment: { type: 'card', paid: false },
      },
    ]
  })
  afterEach(() => vi.unstubAllEnvs())

  it('status by group, time remembered', async () => {
    const res = await call(body())
    expect(res.status).toBe(200)
    expect(db.orders[0]).toMatchObject({
      status: 'відправлено',
      keycrmStatusId: 11,
      keycrmStatusChangedAt: '2026-12-03T12:00:00.000Z',
    })
  })

  it('newer then older (KeyCRM retry snapshot) → the older is ignored', async () => {
    await call(
      body({ status_id: 12, status_group_id: 5, status_changed_at: '2026-12-03 13:00:00' }),
    )
    await call(body()) // the 12:00 «відправлено» retried after 13:00 «виконано»
    expect(db.orders[0]?.status).toBe('виконано')
    expect(db.updates).toHaveLength(1)
  })

  it('a duplicate is a no-op', async () => {
    await call(body())
    await call(body())
    expect(db.updates).toHaveLength(1)
  })

  it('paid → payment.paid, other payment fields kept', async () => {
    await call(
      body({
        payment_status: 'paid',
        status_changed_at: '2026-12-03 10:00:00',
        status_id: 1,
        status_group_id: 1,
      }),
    )
    expect(db.orders[0]?.payment).toEqual({ type: 'card', paid: true })
  })

  it('found by keycrmId when source_uuid is absent', async () => {
    await call(body({ source_uuid: null }))
    expect(db.orders[0]?.status).toBe('відправлено')
  })

  it('an order from another source → 2xx, nothing written', async () => {
    const res = await call(body({ id: 9999, source_uuid: 'PROM-1' }))
    expect(res.status).toBe(200)
    expect(db.updates).toHaveLength(0)
  })

  it.each([[null], ['wrong'], ['']])('secret header %j → 404', async (s) => {
    expect((await call(body(), s)).status).toBe(404)
    expect(db.updates).toHaveLength(0)
  })

  it('KeyCRM off → 404', async () => {
    vi.stubEnv('KEYCRM_ENABLED', 'false')
    expect((await call(body())).status).toBe(404)
  })

  it('bad body → 400', async () => {
    expect((await call({ nope: 1 })).status).toBe(400)
  })
})
