import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { sendOrderConfirmation, __test } from './index'

const order = {
  number: 'DLS-1001',
  customerName: 'Іван',
  email: 'ivan@example.com',
  total: 7800,
  items: [
    { name: 'Фара ліва', qty: 1, price: 4500 },
    { name: 'Амортизатор', qty: 2, price: 1650 },
  ],
  deliveryLabel: 'Нова пошта',
  paymentLabel: 'Карткою онлайн',
}

describe('email.buildText', () => {
  it('lists items, qty and total in uk', () => {
    const text = __test.buildText(order)
    expect(text).toContain('замовлення №DLS-1001')
    expect(text).toContain('Амортизатор × 2')
    expect(text).toContain('7 800 ₴')
    expect(__test.buildSubject(order)).toContain('DLS-1001')
  })
})

describe('email.sendOrderConfirmation', () => {
  const OLD = { ...process.env }
  beforeEach(() => {
    delete process.env.RESEND_API_KEY
    delete process.env.EMAIL_FROM
  })
  afterEach(() => {
    process.env = { ...OLD }
    vi.restoreAllMocks()
  })

  it('logs (does not throw) when no provider is configured', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const r = await sendOrderConfirmation(order)
    expect(r).toEqual({ delivered: false, transport: 'log' })
  })

  it('sends via Resend when configured', async () => {
    process.env.RESEND_API_KEY = 'rk'
    process.env.EMAIL_FROM = 'DLSAuto <no-reply@dls.ua>'
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://api.resend.com/emails')
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer rk')
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'e1' }),
        text: async () => '',
      } as unknown as Response
    })
    const r = await sendOrderConfirmation(order, { fetchImpl })
    expect(r).toEqual({ delivered: true, transport: 'resend' })
  })

  it('falls back to log if Resend fails (order must not fail)', async () => {
    process.env.RESEND_API_KEY = 'rk'
    process.env.EMAIL_FROM = 'x@y.z'
    vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetchImpl = vi.fn(async () => {
      throw new Error('down')
    })
    const r = await sendOrderConfirmation(order, { fetchImpl })
    expect(r.transport).toBe('log')
    expect(r.delivered).toBe(false)
  })

  it('skips sending with no email address', async () => {
    const r = await sendOrderConfirmation({ ...order, email: '' })
    expect(r).toEqual({ delivered: false, transport: 'log' })
  })
})
