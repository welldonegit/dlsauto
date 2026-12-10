import { beforeEach, describe, expect, it, vi } from 'vitest'

// placeOrder must refuse an order without a picked delivery point BEFORE it
// touches the DB (owner 10.12). Everything with side effects is mocked; the
// payload client must never be requested for a refused order.
const { getPayloadClient } = vi.hoisted(() => ({
  getPayloadClient: vi.fn(async (): Promise<never> => {
    throw new Error('DB must not be reached')
  }),
}))
vi.mock('@/lib/payload', () => ({ getPayloadClient }))
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('@/integrations/email', () => ({
  sendOrderConfirmation: vi.fn(),
  sendOrderNotification: vi.fn(),
}))
vi.mock('@/lib/cart-data', () => ({ cartLines: vi.fn() }))
vi.mock('@/lib/data', () => ({ TAG: { products: 'products' }, getSettings: vi.fn() }))
vi.mock('@/integrations/keycrm', () => ({ applyStockRows: vi.fn() }))
vi.mock('@/lib/keycrm/checkout-check', () => ({ checkKeycrmAvailability: vi.fn() }))
vi.mock('@/lib/keycrm/db', () => ({ pgStockStore: vi.fn() }))
vi.mock('@/lib/order-payment', () => ({ ensureInvoiceForOrder: vi.fn() }))
vi.mock('@/lib/reserve', () => ({ reserveLines: vi.fn(), restoreLines: vi.fn() }))

const { placeOrder } = await import('./actions')
type Input = Parameters<typeof placeOrder>[0]

const base: Omit<Input, 'delivery'> = {
  items: [{ sku: 'DLS-1', qty: 1 }],
  customer: { name: 'Іван', phone: '+380501234567' },
  payment: 'cod',
  locale: 'uk',
}

describe('placeOrder — required delivery point (owner 10.12)', () => {
  beforeEach(() => {
    getPayloadClient.mockClear()
  })

  it('NP branch typed but not picked (no ref) → invalid branch, no order', async () => {
    const res = await placeOrder({
      ...base,
      delivery: {
        type: 'np',
        kind: 'branch',
        city: 'Дніпро',
        cityRef: 'c1',
        branch: 'Відділення 5',
      },
    })
    expect(res).toEqual({ ok: false, error: 'invalid', fields: ['branch'] })
    expect(getPayloadClient).not.toHaveBeenCalled()
  })

  it('NP locker without ref → invalid branch', async () => {
    const res = await placeOrder({
      ...base,
      delivery: { type: 'np', kind: 'locker', city: 'Дніпро', cityRef: 'c1' },
    })
    expect(res).toEqual({ ok: false, error: 'invalid', fields: ['branch'] })
  })

  it('Delivery warehouse without city / point refs → invalid city + branch', async () => {
    const res = await placeOrder({
      ...base,
      delivery: { type: 'delivery', city: 'Дніпро', branch: 'Склад 1' },
    })
    expect(res).toEqual({ ok: false, error: 'invalid', fields: ['city', 'branch'] })
    expect(getPayloadClient).not.toHaveBeenCalled()
  })

  it('NP door without the address → invalid branch', async () => {
    const res = await placeOrder({
      ...base,
      delivery: { type: 'np', kind: 'door', city: 'Київ', branch: '' },
    })
    expect(res).toEqual({ ok: false, error: 'invalid', fields: ['branch'] })
  })

  it('a picked point and pickup pass the check (reach the DB step)', async () => {
    for (const delivery of [
      {
        type: 'np' as const,
        kind: 'branch' as const,
        city: 'Дніпро',
        cityRef: 'c1',
        branch: 'Відділення 5',
        branchRef: 'w5',
      },
      {
        type: 'delivery' as const,
        city: 'Дніпро',
        cityRef: 'c1',
        branch: 'Склад 1',
        branchRef: 'w1',
      },
      { type: 'np' as const, kind: 'door' as const, city: 'Київ', branch: 'вул. Січова, 1' },
      { type: 'pickup' as const, pointId: 1 },
    ]) {
      getPayloadClient.mockClear()
      await expect(placeOrder({ ...base, delivery })).rejects.toThrow('DB must not be reached')
      expect(getPayloadClient).toHaveBeenCalledTimes(1)
    }
  })
})
