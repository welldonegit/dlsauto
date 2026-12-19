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
vi.mock('@/integrations/monopay', () => ({ isConfigured: vi.fn(() => false) }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: vi.fn(() => '1.2.3.4') }))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn(() => true) }))
vi.mock('@/lib/telegram/outbox', () => ({ enqueueTelegram: vi.fn(async () => {}) }))
vi.mock('@/integrations/telegram', () => ({ orderMessage: vi.fn(() => '') }))

const { cartLines } = await import('@/lib/cart-data')
const { getSettings } = await import('@/lib/data')
const { reserveLines } = await import('@/lib/reserve')
const { checkKeycrmAvailability } = await import('@/lib/keycrm/checkout-check')
const email = await import('@/integrations/email')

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

// Owner 19.12: placeOrder accepts only a payment method the checkout offers for
// this cart (`paymentMethods`, same as the UI); otherwise no order, `invalid`.
describe('placeOrder — payment method must be offered for the cart', () => {
  const create = vi.fn(async () => ({ id: 1, createdAt: '2026-12-19T10:00:00Z' }))
  const payloadMock = {
    find: vi.fn(async () => ({ docs: [{ id: 7, sku: 'DLS-1', keycrmOfferId: null }] })),
    create,
    update: vi.fn(async () => ({})),
    findByID: vi.fn(async () => ({ name: 'Склад', address: 'Дніпро' })),
    db: { pool: { connect: vi.fn(async () => ({ release: vi.fn() })) } },
  }
  const pickup = { type: 'pickup' as const, pointId: 1 }
  const line = (bulky: boolean) => ({
    sku: 'DLS-1',
    name: 'Деталь',
    price: 5000,
    availability: 'in_stock',
    maxQty: 1,
    bulky,
  })
  const settings = (prepayment: { enabled: boolean; amount: number | null }) => ({
    payment: { cardOnline: true, cashOnDelivery: true, prepayment },
  })

  beforeEach(() => {
    create.mockClear()
    vi.mocked(reserveLines).mockReset()
    vi.mocked(reserveLines).mockResolvedValue([])
    getPayloadClient.mockImplementation(async () => payloadMock as never)
    vi.mocked(checkKeycrmAvailability).mockResolvedValue({ checked: false } as never)
    vi.mocked(email.sendOrderConfirmation).mockResolvedValue(undefined as never)
    vi.mocked(email.sendOrderNotification).mockResolvedValue(undefined as never)
  })

  it('bulky part + cash on delivery → invalid payment, nothing reserved or created', async () => {
    vi.mocked(cartLines).mockResolvedValue([line(true)] as never)
    vi.mocked(getSettings).mockResolvedValue(settings({ enabled: true, amount: 3000 }) as never)
    const res = await placeOrder({ ...base, payment: 'cod', delivery: pickup })
    expect(res).toEqual({ ok: false, error: 'invalid', fields: ['payment'] })
    expect(reserveLines).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })

  it('prepayment switched off + «передплата» → invalid payment, no order', async () => {
    vi.mocked(cartLines).mockResolvedValue([line(true)] as never)
    vi.mocked(getSettings).mockResolvedValue(settings({ enabled: false, amount: 3000 }) as never)
    const res = await placeOrder({ ...base, payment: 'prepayment', delivery: pickup })
    expect(res).toEqual({ ok: false, error: 'invalid', fields: ['payment'] })
    expect(create).not.toHaveBeenCalled()
  })

  it('an offered method → the order is created', async () => {
    vi.mocked(cartLines).mockResolvedValue([line(true)] as never)
    vi.mocked(getSettings).mockResolvedValue(settings({ enabled: true, amount: 3000 }) as never)
    const res = await placeOrder({ ...base, payment: 'prepayment', delivery: pickup })
    expect(res).toEqual({ ok: true, number: 'DLS-100001' })
    expect(create).toHaveBeenCalledTimes(1)
  })
})
