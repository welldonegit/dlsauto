import { beforeEach, describe, expect, it, vi } from 'vitest'

import { __resetRateLimit, checkRateLimit } from '@/lib/rate-limit'

import { type LeadDeps, type LeadRecord, __resetLeadInFlight, acceptLead } from './submit'
import { LEAD_DEDUPE_WINDOW_MS, LEAD_RATE_LIMIT } from './validate'

const PHONE = '+380671234567'
const T0 = Date.UTC(2026, 11, 6, 12)

/** An in-memory `leads` table + spies standing in for Payload / email / log. */
function harness(over: Partial<LeadDeps> = {}) {
  const rows: (LeadRecord & { id: number; createdAt: number })[] = []
  const logs: string[] = []
  let clock = T0
  const deps: LeadDeps = {
    hasRecent: async (phone, type, since, topic) =>
      rows.some(
        (r) =>
          r.phone === phone &&
          r.type === type &&
          r.createdAt >= since.getTime() &&
          (topic === undefined || (r.message ?? '').split('\n', 1)[0] === topic),
      ),
    create: async (data) => {
      const row = { ...data, id: rows.length + 1, createdAt: clock }
      rows.push(row)
      return { id: row.id }
    },
    findProduct: async (id) =>
      id === 7 ? { name: 'Фара ліва', sku: 'FR06-0002', path: '/product/fara-FR06-0002' } : null,
    findVacancy: async (slug) =>
      ({ avtoslyusar: 'Автослюсар', avtorozbirnyk: 'Авторозбирник' })[slug] ?? null,
    allow: (key, o) => checkRateLimit(key, { ...o, now: clock }),
    ip: async () => '1.2.3.4',
    utm: async () => ({ source: 'google' }),
    notify: vi.fn(async () => undefined),
    log: (level, msg) => logs.push(`${level} ${msg}`),
    now: () => clock,
    ...over,
  }
  return { deps, rows, logs, tick: (ms: number) => (clock += ms) }
}

beforeEach(() => {
  __resetRateLimit()
  __resetLeadInFlight()
})

describe('acceptLead', () => {
  it('creates the lead with type, normalised phone, message, product and utm, then notifies', async () => {
    const h = harness()
    const res = await acceptLead(
      {
        form: 'contacts',
        phone: '067 123 45 67',
        name: 'Іван',
        car: 'Ford Ranger',
        what: 'фара',
        productId: 7,
        page: '/contacts',
        extra: 'dropped',
      },
      h.deps,
    )
    expect(res).toEqual({ ok: true })
    expect(h.rows).toHaveLength(1)
    expect(h.rows[0]).toMatchObject({
      type: 'ask-about-part',
      phone: PHONE,
      name: 'Іван',
      message: 'Авто: Ford Ranger\nЩо шукає: фара',
      product: 7,
      utm: { source: 'google' },
    })
    expect(h.rows[0]).not.toHaveProperty('extra')
    expect(h.deps.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 1,
        page: '/contacts',
        product: expect.objectContaining({ sku: 'FR06-0002' }),
      }),
    )
  })

  it('does not link a product that is missing or hidden', async () => {
    const h = harness()
    await acceptLead({ form: 'contacts', phone: PHONE, what: 'фара', productId: 99 }, h.deps)
    expect(h.rows[0]).not.toHaveProperty('product')
  })

  it('bot trap: answers success, creates nothing, sends nothing', async () => {
    const h = harness()
    const res = await acceptLead({ form: 'footer', phone: PHONE, website: 'spam' }, h.deps)
    expect(res).toEqual({ ok: true, counted: false })
    expect(h.rows).toHaveLength(0)
    expect(h.deps.notify).not.toHaveBeenCalled()
  })

  it('invalid input → invalid, nothing created', async () => {
    const h = harness()
    expect(await acceptLead({ form: 'footer', phone: '067' }, h.deps)).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(h.rows).toHaveLength(0)
  })

  it('repeat: same phone and type inside the window → success, no second record', async () => {
    const h = harness()
    await acceptLead({ form: 'footer', phone: PHONE }, h.deps)
    h.tick(60_000)
    // header dialog is also a callback — same phone+type is the same lead
    expect(await acceptLead({ form: 'header', phone: '0671234567', name: 'Іван' }, h.deps)).toEqual(
      { ok: true, counted: false },
    )
    expect(h.rows).toHaveLength(1)
    expect(h.deps.notify).toHaveBeenCalledTimes(1)
  })

  it('repeat window: another type, or after the window, is a new lead', async () => {
    const h = harness()
    await acceptLead({ form: 'footer', phone: PHONE }, h.deps)
    await acceptLead({ form: 'contacts', phone: PHONE, what: 'фара' }, h.deps)
    expect(h.rows).toHaveLength(2)
    h.tick(LEAD_DEDUPE_WINDOW_MS + 1)
    await acceptLead({ form: 'footer', phone: PHONE }, h.deps)
    expect(h.rows).toHaveLength(3)
  })

  it('double click: two concurrent submits create one record', async () => {
    const h = harness()
    const [a, b] = await Promise.all([
      acceptLead({ form: 'footer', phone: PHONE }, h.deps),
      acceptLead({ form: 'footer', phone: PHONE }, h.deps),
    ])
    expect(a).toEqual({ ok: true })
    expect(b).toEqual({ ok: true })
    expect(h.rows).toHaveLength(1)
  })

  it('rate limit per IP → rate_limited; a repeat of an existing lead does not burn it', async () => {
    const h = harness()
    for (let i = 0; i < LEAD_RATE_LIMIT; i++) {
      expect(await acceptLead({ form: 'footer', phone: `+38067123456${i}` }, h.deps)).toEqual({
        ok: true,
      })
    }
    // a repeat is answered from the dedupe check, before the limiter
    expect(await acceptLead({ form: 'footer', phone: '+380671234560' }, h.deps)).toEqual({
      ok: true,
      counted: false,
    })
    expect(await acceptLead({ form: 'footer', phone: '+380501112233' }, h.deps)).toEqual({
      ok: false,
      error: 'rate_limited',
    })
    expect(h.rows).toHaveLength(LEAD_RATE_LIMIT)
  })

  it('mail failure: the lead is created and the buyer sees success', async () => {
    const h = harness({
      notify: vi.fn(async () => {
        throw new Error('smtp down')
      }),
    })
    expect(await acceptLead({ form: 'footer', phone: PHONE }, h.deps)).toEqual({ ok: true })
    expect(h.rows).toHaveLength(1)
    expect(h.logs.some((l) => l.includes('notify failed'))).toBe(true)
  })

  it('store failure → server error, no notify', async () => {
    const h = harness({
      create: async () => {
        throw new Error('db down')
      },
    })
    expect(await acceptLead({ form: 'footer', phone: PHONE }, h.deps)).toEqual({
      ok: false,
      error: 'server',
    })
    expect(h.deps.notify).not.toHaveBeenCalled()
  })

  it('logs carry no phone and no name', async () => {
    const h = harness()
    await acceptLead({ form: 'header', phone: PHONE, name: 'Іван' }, h.deps)
    await acceptLead({ form: 'header', phone: PHONE, name: 'Іван' }, h.deps)
    await acceptLead({ form: 'header', phone: '067', name: 'Іван' }, h.deps)
    await acceptLead({ form: 'header', phone: PHONE, name: 'Іван', website: 'x' }, h.deps)
    expect(h.logs.length).toBeGreaterThan(0)
    for (const l of h.logs) {
      expect(l).not.toMatch(/\d{9}/)
      expect(l).not.toContain('Іван')
    }
  })

  it('service forms: created with the type the server picks and the built message', async () => {
    const h = harness()
    await acceptLead({ form: 'fuel', phone: PHONE, comment: 'Димить', type: 'callback' }, h.deps)
    await acceptLead({ form: 'buyout', phone: PHONE, car: 'Ford Ranger 2008' }, h.deps)
    await acceptLead({ form: 'car-order', phone: PHONE, car: 'L200', budget: '12000$' }, h.deps)
    expect(h.rows.map((r) => [r.type, r.message])).toEqual([
      ['sto', 'Послуга: Ремонт паливної апаратури\nКоментар: Димить'],
      ['buyout', 'Послуга: Викуп авто на розбірку\nАвто: Ford Ranger 2008'],
      ['car-order', 'Послуга: Пригін авто під замовлення\nАвто: L200\nБюджет: 12000$'],
    ])
    expect(h.deps.notify).toHaveBeenCalledTimes(3)
  })

  it('service forms: the bot trap drops them silently', async () => {
    const h = harness()
    for (const form of ['sto', 'fuel', 'buyout', 'car-order']) {
      expect(
        await acceptLead({ form, phone: PHONE, car: 'Ford Ranger', website: 'spam' }, h.deps),
      ).toEqual({ ok: true, counted: false })
    }
    expect(h.rows).toHaveLength(0)
    expect(h.deps.notify).not.toHaveBeenCalled()
  })

  it('service forms: a repeat within the window is one lead; sto and fuel share the type', async () => {
    const h = harness()
    await acceptLead({ form: 'sto', phone: PHONE }, h.deps)
    h.tick(60_000)
    // fuel is an sto lead too — same phone+type, no second record
    expect(await acceptLead({ form: 'fuel', phone: '0671234567' }, h.deps)).toEqual({
      ok: true,
      counted: false,
    })
    await acceptLead({ form: 'buyout', phone: PHONE, car: 'Ford Ranger' }, h.deps)
    await acceptLead({ form: 'buyout', phone: PHONE, car: 'Ford Ranger' }, h.deps)
    await acceptLead({ form: 'car-order', phone: PHONE, car: 'L200' }, h.deps)
    await acceptLead({ form: 'car-order', phone: PHONE, car: 'L200' }, h.deps)
    expect(h.rows.map((r) => r.type)).toEqual(['sto', 'buyout', 'car-order'])
    h.tick(LEAD_DEDUPE_WINDOW_MS + 1)
    await acceptLead({ form: 'fuel', phone: PHONE }, h.deps)
    expect(h.rows).toHaveLength(4)
  })

  it('service forms: a missing required car is invalid, nothing created', async () => {
    const h = harness()
    expect(await acceptLead({ form: 'buyout', phone: PHONE }, h.deps)).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(h.rows).toHaveLength(0)
  })
})

describe('vacancy reply (STAGE_VACANCIES)', () => {
  const reply = {
    form: 'vacancy',
    vacancy: 'avtoslyusar',
    name: 'Петро',
    phone: '067 123 45 67',
    comment: 'Працював на СТО 3 роки\nготовий вийти з понеділка',
  }

  it('the server picks the type and puts the looked-up vacancy title in the message', async () => {
    const h = harness()
    const res = await acceptLead({ ...reply, type: 'callback' }, h.deps)
    expect(res).toEqual({ ok: true })
    expect(h.rows).toHaveLength(1)
    expect(h.rows[0]).toMatchObject({
      type: 'vacancy',
      phone: PHONE,
      name: 'Петро',
      message: 'Вакансія: Автослюсар\nПро себе: Працював на СТО 3 роки\nготовий вийти з понеділка',
    })
    expect(h.rows[0]).not.toHaveProperty('product')
  })

  it('an unknown or unpublished vacancy keeps the lead with the slug', async () => {
    const h = harness()
    await acceptLead({ ...reply, vacancy: 'menedzher-z-prodazhu', comment: '' }, h.deps)
    expect(h.rows[0]?.message).toBe('Вакансія: menedzher-z-prodazhu')
  })

  it('a filled bot trap is answered with success and creates nothing', async () => {
    const h = harness()
    const res = await acceptLead({ ...reply, website: 'http://spam' }, h.deps)
    expect(res).toEqual({ ok: true, counted: false })
    expect(h.rows).toHaveLength(0)
    expect(h.deps.notify).not.toHaveBeenCalled()
  })

  it('a repeat within the window gives success without a second record', async () => {
    const h = harness()
    await acceptLead(reply, h.deps)
    h.tick(LEAD_DEDUPE_WINDOW_MS - 1000)
    const again = await acceptLead(reply, h.deps)
    expect(again).toEqual({ ok: true, counted: false })
    expect(h.rows).toHaveLength(1)
  })

  it('the same phone replying to another vacancy within the window is a second lead', async () => {
    const h = harness()
    await acceptLead(reply, h.deps)
    h.tick(60_000)
    expect(await acceptLead({ ...reply, vacancy: 'avtorozbirnyk' }, h.deps)).toEqual({ ok: true })
    expect(h.rows.map((r) => r.message?.split('\n', 1)[0])).toEqual([
      'Вакансія: Автослюсар',
      'Вакансія: Авторозбирник',
    ])
    // …and a repeat to either of them is still no third record.
    h.tick(60_000)
    await acceptLead({ ...reply, vacancy: 'avtorozbirnyk' }, h.deps)
    await acceptLead(reply, h.deps)
    expect(h.rows).toHaveLength(2)
    expect(h.deps.notify).toHaveBeenCalledTimes(2)
  })

  it('parallel replies to two vacancies are two leads', async () => {
    const h = harness()
    await Promise.all([
      acceptLead(reply, h.deps),
      acceptLead({ ...reply, vacancy: 'avtorozbirnyk' }, h.deps),
    ])
    expect(h.rows).toHaveLength(2)
  })

  it('a parallel double click joins the first submission', async () => {
    const h = harness()
    const [a, b] = await Promise.all([acceptLead(reply, h.deps), acceptLead(reply, h.deps)])
    expect(a).toEqual({ ok: true })
    expect(b).toEqual({ ok: true })
    expect(h.rows).toHaveLength(1)
  })

  it('rejects a reply without a name or with a non-slug vacancy', async () => {
    const h = harness()
    expect(await acceptLead({ ...reply, name: ' ' }, h.deps)).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(await acceptLead({ ...reply, vacancy: 'Директор <b>' }, h.deps)).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(await acceptLead({ ...reply, vacancy: undefined }, h.deps)).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(h.rows).toHaveLength(0)
  })
})

describe('acceptLead — photos (STAGE_FORMS_24B)', () => {
  const TOKEN = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e'

  it('attaches only the photos the claim lets through, then back-links them', async () => {
    const attached: [number | string, number[]][] = []
    const h = harness({
      claimPhotos: async (ids) => ids.filter((id) => id !== 13),
      attachPhotos: async (leadId, ids) => {
        attached.push([leadId, ids])
      },
    })
    const res = await acceptLead(
      { form: 'contacts', phone: PHONE, what: 'фара', photos: [11, 12, 13], photoToken: TOKEN },
      h.deps,
    )
    expect(res).toEqual({ ok: true })
    expect(h.rows[0].photo).toEqual([11, 12])
    expect(attached).toEqual([[1, [11, 12]]])
  })

  it('photos are refused on other forms, over three, or without a token', async () => {
    const h = harness({ claimPhotos: async (ids) => ids })
    const bad = [
      { form: 'footer', phone: PHONE, photos: [1], photoToken: TOKEN },
      { form: 'contacts', phone: PHONE, what: 'x', photos: [1, 2, 3, 4], photoToken: TOKEN },
      { form: 'contacts', phone: PHONE, what: 'x', photos: [1], photoToken: 'nope' },
    ]
    for (const input of bad) {
      expect(await acceptLead(input, h.deps)).toEqual({ ok: false, error: 'invalid' })
    }
    expect(h.rows).toHaveLength(0)
  })
})
