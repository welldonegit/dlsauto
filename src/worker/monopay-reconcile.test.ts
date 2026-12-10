import { beforeEach, describe, expect, it, vi } from 'vitest'

// Expired unpaid monoPay orders release their reserve; the worker must then ask
// the web process to drop the products cache — once per run, and only when a
// reserve was actually released (batch 22).
const m = vi.hoisted(() => ({
  orders: [] as unknown[],
  expire: vi.fn(),
}))
vi.mock('@/lib/payload', () => ({
  getPayloadClient: async () => ({
    find: async () => ({ docs: m.orders }),
    update: async () => ({}),
  }),
}))
vi.mock('@/lib/data', () => ({ getSettings: async () => ({ notifyEmail: '' }) }))
vi.mock('@/lib/keycrm/db', () => ({ stockTags: () => ['products'] }))
vi.mock('@/lib/keycrm/revalidate', () => ({ revalidateFromWorker: vi.fn() }))
vi.mock('@/lib/order-cancel', () => ({ expireUnpaidOrder: m.expire }))
vi.mock('@/integrations/email', () => ({ sendOrderPaymentNotification: async () => {} }))
vi.mock('@/integrations/http', () => ({ log: () => {} }))
vi.mock('@/integrations/monopay', () => ({
  getInvoiceStatus: vi.fn(),
  MonopayRateLimitedError: class extends Error {},
}))

const { runMonopayReconcile } = await import('./monopay-reconcile')

const NOW = Date.parse('2026-12-10T12:00:00Z')
const expiredOrder = (id: number) => ({
  id,
  number: `DLS-${100000 + id}`,
  createdAt: '2026-12-10T08:00:00Z',
  totals: { total: 1000 },
  payment: {
    monopayInvoiceId: `inv-${id}`,
    monopayValidUntil: '2026-12-10T11:00:00Z',
    monopayStatus: 'created',
  },
})

describe('runMonopayReconcile — cache drop after released reserves', () => {
  beforeEach(() => {
    m.expire.mockReset()
  })

  it('two released orders → one revalidate of the products tag', async () => {
    m.orders = [expiredOrder(1), expiredOrder(2)]
    m.expire.mockResolvedValue('ok')
    const revalidate = vi.fn(async () => {})
    const res = await runMonopayReconcile({ now: NOW, revalidate })
    expect(res.expired).toBe(2)
    expect(revalidate).toHaveBeenCalledTimes(1)
    expect(revalidate).toHaveBeenCalledWith(['products'])
  })

  it('reserve kept (order already in KeyCRM) → no revalidate', async () => {
    m.orders = [expiredOrder(3)]
    m.expire.mockResolvedValue('kept')
    const revalidate = vi.fn(async () => {})
    const res = await runMonopayReconcile({ now: NOW, revalidate })
    expect(res.expired).toBe(1)
    expect(revalidate).not.toHaveBeenCalled()
  })

  it('nothing expired → no revalidate', async () => {
    m.orders = []
    const revalidate = vi.fn(async () => {})
    await runMonopayReconcile({ now: NOW, revalidate })
    expect(revalidate).not.toHaveBeenCalled()
  })

  it('a failing revalidate does not fail the run', async () => {
    m.orders = [expiredOrder(4)]
    m.expire.mockResolvedValue('ok')
    const revalidate = vi.fn(async () => {
      throw new Error('web down')
    })
    await expect(runMonopayReconcile({ now: NOW, revalidate })).resolves.toMatchObject({
      expired: 1,
    })
  })
})
