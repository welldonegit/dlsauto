import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { sendLeadNotification, sendOrderConfirmation, sendOrderNotification, __test } from './index'

const order = {
  number: 'DLS-1001',
  customerName: 'Іван',
  email: 'ivan@example.com',
  total: 7800,
  items: [
    { name: 'Фара ліва', sku: 'FR06-0002', qty: 1, price: 4500 },
    { name: 'Амортизатор', sku: 'ND22-0007', qty: 2, price: 1650 },
  ],
  deliveryLabel: 'Нова пошта',
  paymentLabel: 'Карткою онлайн',
}

describe('email.buildText', () => {
  it('lists items, qty and total in uk', () => {
    const text = __test.buildText(order)
    expect(text).toContain('замовлення №DLS-1001')
    expect(text).toContain('Амортизатор (арт. ND22-0007) × 2')
    expect(text).toContain('(арт. FR06-0002)')
    expect(text).toContain('7 800 ₴')
    expect(__test.buildSubject(order)).toContain('DLS-1001')
  })

  it('shows method, city and branch for a carrier delivery (owner 02.12)', () => {
    const text = __test.buildText({
      ...order,
      deliveryLabel: 'Нова пошта',
      city: 'Дніпро',
      warehouse: 'Відділення №12',
    })
    expect(text).toContain('Доставка: Нова пошта')
    expect(text).toContain('Місто: Дніпро')
    expect(text).toContain('Відділення: Відділення №12')
  })

  it('shows the pickup point address for self-pickup', () => {
    const text = __test.buildText({
      ...order,
      deliveryLabel: 'Самовивіз',
      pickupAddress: 'DLSAuto, Запоріжжя, вул. Складська 1',
    })
    expect(text).toContain('Доставка: Самовивіз')
    expect(text).toContain('Пункт видачі: DLSAuto, Запоріжжя, вул. Складська 1')
    expect(text).not.toContain('Місто:')
    expect(text).not.toContain('Відділення:')
  })
})

describe('email.buildNotifyText (manager notification)', () => {
  const notify = {
    to: 'manager@dls.ua',
    number: 'DLS-1001',
    total: 7800,
    items: order.items,
    customer: { name: 'Іван', phone: '+380671234567', email: 'ivan@example.com' },
    deliveryLabel: 'Нова пошта',
    deliveryDetails: 'Київ, Відділення №1',
    paymentLabel: 'Карткою онлайн',
    utm: { source: 'google', medium: 'cpc' },
    adminUrl: 'https://dls.ua/admin/collections/orders/5',
  }
  it('includes number, items, customer, delivery, payment, UTM and admin link', () => {
    const t = __test.buildNotifyText(notify)
    expect(t).toContain('Нове замовлення №DLS-1001')
    expect(t).toContain('Амортизатор (арт. ND22-0007) × 2')
    expect(t).toContain('+380671234567')
    expect(t).toContain('Київ, Відділення №1')
    expect(t).toContain('source=google')
    expect(t).toContain('/admin/collections/orders/5')
  })
})

describe('email.sendOrderNotification', () => {
  const OLD = { ...process.env }
  afterEach(() => {
    process.env = { ...OLD }
    vi.restoreAllMocks()
  })
  const base = {
    number: 'DLS-1',
    total: 500,
    items: [{ name: 'Деталь', sku: 'UNI-0001', qty: 1, price: 500 }],
    customer: { name: 'Т', phone: '+380670000000' },
    deliveryLabel: 'Самовивіз',
    paymentLabel: 'При отриманні',
  }

  it('logs (no throw) when the manager email is not set', async () => {
    delete process.env.RESEND_API_KEY
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const r = await sendOrderNotification({ ...base, to: '' })
    expect(r).toEqual({ delivered: false, transport: 'log' })
  })

  it('sends via Resend when configured', async () => {
    process.env.RESEND_API_KEY = 'rk'
    process.env.EMAIL_FROM = 'x@y.z'
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toBe('https://api.resend.com/emails')
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'e' }),
        text: async () => '',
      } as unknown as Response
    })
    const r = await sendOrderNotification({ ...base, to: 'm@dls.ua' }, { fetchImpl })
    expect(r).toEqual({ delivered: true, transport: 'resend' })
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

describe('email.sendLeadNotification (manager, STAGE_LEADS)', () => {
  const lead = {
    to: 'manager@dls.ua',
    id: 12,
    typeLabel: 'Запитати про деталь',
    name: 'Іван',
    phone: '+380671234567',
    message: 'Авто: Ford Ranger\nЩо шукає: фара ліва',
    product: { name: 'Фара ліва', sku: 'FR06-0002', url: 'https://dls.ua/product/fara-FR06-0002' },
    pageUrl: 'https://dls.ua/contacts',
    utm: { source: 'google', medium: 'cpc' },
    adminUrl: 'https://dls.ua/admin/collections/leads/12',
  }

  it('builds the uk letter with every field', () => {
    const text = __test.buildLeadText(lead)
    expect(text).toContain('Нова заявка: Запитати про деталь')
    expect(text).toContain('Імʼя: Іван')
    expect(text).toContain('Телефон: +380671234567')
    expect(text).toContain('Що шукає: фара ліва')
    expect(text).toContain(
      'Товар: Фара ліва (арт. FR06-0002) — https://dls.ua/product/fara-FR06-0002',
    )
    expect(text).toContain('Сторінка: https://dls.ua/contacts')
    expect(text).toContain('UTM: source=google, medium=cpc')
    expect(text).toContain('Заявка в адмінці: https://dls.ua/admin/collections/leads/12')
  })

  describe('log fallback', () => {
    const env = { ...process.env }
    let lines: string[]
    beforeEach(() => {
      lines = []
      vi.spyOn(console, 'info').mockImplementation((m: string) => void lines.push(m))
      vi.spyOn(console, 'error').mockImplementation((m: string) => void lines.push(m))
    })
    afterEach(() => {
      vi.restoreAllMocks()
      process.env = { ...env }
    })

    it('no provider → the letter goes to the log without name and phone', async () => {
      delete process.env.RESEND_API_KEY
      const r = await sendLeadNotification(lead)
      expect(r).toEqual({ delivered: false, transport: 'log' })
      const out = lines.join('\n')
      expect(out).toContain('Нова заявка: Запитати про деталь')
      expect(out).toContain('Телефон: [приховано]')
      expect(out).not.toContain('671234567')
      expect(out).not.toContain('Іван')
    })

    it('provider fails → logged without personal data, never throws', async () => {
      process.env.RESEND_API_KEY = 'k'
      process.env.EMAIL_FROM = 'shop@dls.ua'
      const fetchImpl = vi.fn(async () => new Response('down', { status: 500 }))
      const r = await sendLeadNotification(lead, { fetchImpl })
      expect(r.delivered).toBe(false)
      const out = lines.join('\n')
      expect(out).toContain('send failed')
      expect(out).not.toContain('671234567')
      expect(out).not.toContain('Іван')
    })
  })
})

describe('email order letters in the log (batch 4: no personal data)', () => {
  const env = { ...process.env }
  let lines: string[]
  beforeEach(() => {
    lines = []
    vi.spyOn(console, 'info').mockImplementation((m: string) => void lines.push(m))
    vi.spyOn(console, 'error').mockImplementation((m: string) => void lines.push(m))
    delete process.env.RESEND_API_KEY
    delete process.env.EMAIL_FROM
  })
  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...env }
  })

  const notify = {
    to: 'manager@dls.ua',
    number: 'DLS-1001',
    total: 7800,
    items: order.items,
    customer: { name: 'Іван Петренко', phone: '+380671234567', email: 'ivan@example.com' },
    deliveryLabel: 'Самовивіз',
    paymentLabel: 'При отриманні',
  }
  const noPersonalData = (out: string) => {
    expect(out).not.toContain('Іван')
    expect(out).not.toContain('Петренко')
    expect(out).not.toContain('671234567')
    expect(out).not.toContain('ivan@example.com')
  }

  it('the real manager letter still carries the customer', () => {
    expect(__test.buildNotifyText(notify)).toContain(
      'Клієнт: Іван Петренко, +380671234567, ivan@example.com',
    )
  })

  it('manager letter, no provider → logged with [приховано], number and total kept', async () => {
    const r = await sendOrderNotification(notify)
    expect(r).toEqual({ delivered: false, transport: 'log' })
    const out = lines.join('\n')
    expect(out).toContain('Нове замовлення №DLS-1001')
    expect(out).toContain('Разом: 7 800 ₴')
    expect(out).toContain('Клієнт: [приховано]')
    noPersonalData(out)
  })

  it('manager letter, provider fails → logged without personal data', async () => {
    process.env.RESEND_API_KEY = 'k'
    process.env.EMAIL_FROM = 'shop@dls.ua'
    const fetchImpl = vi.fn(async () => new Response('down', { status: 500 }))
    const r = await sendOrderNotification(notify, { fetchImpl })
    expect(r.delivered).toBe(false)
    const out = lines.join('\n')
    expect(out).toContain('send failed')
    expect(out).toContain('Клієнт: [приховано]')
    noPersonalData(out)
  })

  it('provider set but the send fails → the label says so, not «no provider»', async () => {
    process.env.RESEND_API_KEY = 'k'
    process.env.EMAIL_FROM = 'shop@dls.ua'
    const fetchImpl = vi.fn(async () => new Response('bad', { status: 422 }))
    await sendOrderNotification(notify, { fetchImpl })
    const out = lines.join('\n')
    expect(out).toContain('order DLS-1001 notify (send failed, letter logged)')
    expect(out).not.toContain('no provider')
    noPersonalData(out)
  })

  it('no provider → the label is «no provider»', async () => {
    await sendOrderNotification(notify)
    const out = lines.join('\n')
    expect(out).toContain('order DLS-1001 notify (no provider)')
    expect(out).not.toContain('send failed')
  })

  it('buyer letter, no provider → logged without the name or the address', async () => {
    const r = await sendOrderConfirmation({ ...order, customerName: 'Іван Петренко' })
    expect(r).toEqual({ delivered: false, transport: 'log' })
    const out = lines.join('\n')
    expect(out).toContain('замовлення №DLS-1001')
    expect(out).toContain('Разом: 7 800 ₴')
    noPersonalData(out)
  })

  it('buyer letter sent → the log hides the recipient address', async () => {
    process.env.RESEND_API_KEY = 'k'
    process.env.EMAIL_FROM = 'shop@dls.ua'
    const fetchImpl = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({ id: 'e' }),
          text: async () => '',
        }) as unknown as Response,
    )
    const r = await sendOrderConfirmation(order, { fetchImpl })
    expect(r).toEqual({ delivered: true, transport: 'resend' })
    const out = lines.join('\n')
    expect(out).toContain('order DLS-1001 sent to [приховано]')
    noPersonalData(out)
  })
})

describe('email send failure in the log (deploy findings: no provider text)', () => {
  const env = { ...process.env }
  let lines: string[]
  beforeEach(() => {
    lines = []
    vi.spyOn(console, 'info').mockImplementation((m: string) => void lines.push(m))
    vi.spyOn(console, 'warn').mockImplementation((m: string) => void lines.push(m))
    vi.spyOn(console, 'error').mockImplementation((m: string) => void lines.push(m))
    process.env.RESEND_API_KEY = 'k'
    process.env.EMAIL_FROM = 'shop@dls.ua'
  })
  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...env }
  })

  it('logs the status and the provider error code, not the response text', async () => {
    const body = JSON.stringify({
      statusCode: 422,
      name: 'validation_error',
      message: 'Invalid `to` field: buyer@example.com is not allowed from shop@dls.ua',
    })
    const fetchImpl = vi.fn(async () => new Response(body, { status: 422 }))
    const r = await sendOrderConfirmation(order, { fetchImpl })
    expect(r).toEqual({ delivered: false, transport: 'log' })
    const out = lines.join('\n')
    expect(out).toContain('order DLS-1001 send failed: HTTP 422 validation_error')
    expect(out).not.toContain('example.com')
    expect(out).not.toContain('shop@dls.ua')
    expect(out).not.toContain('Invalid')
  })

  it('a non-JSON error body → status only', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('to=buyer@example.com rejected', { status: 403 }),
    )
    await sendOrderConfirmation(order, { fetchImpl })
    const out = lines.join('\n')
    expect(out).toContain('send failed: HTTP 403')
    expect(out).not.toContain('example.com')
  })

  it('retries exhausted on 5xx → status of the last attempt, no text', async () => {
    const fetchImpl = vi.fn(async () => new Response('mail for buyer@example.com', { status: 503 }))
    await sendOrderConfirmation(order, { fetchImpl })
    const out = lines.join('\n')
    expect(out).toMatch(/send failed: HTTP 503/)
    expect(out).not.toContain('example.com')
  })
})
