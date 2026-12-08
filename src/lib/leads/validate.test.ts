import { describe, expect, it } from 'vitest'

import {
  LEAD_FORMS,
  buildLeadMessage,
  isHoneypotFilled,
  leadTypeForForm,
  normalizeUaPhone,
  parseUtmCookie,
  validateLead,
} from './validate'

describe('normalizeUaPhone', () => {
  it('brings every usual spelling to +380XXXXXXXXX', () => {
    for (const raw of [
      '+380671234567',
      '380671234567',
      '0671234567',
      '80671234567',
      '+38 (067) 123 45 67',
      ' 067-123-45-67 ',
    ]) {
      expect(normalizeUaPhone(raw)).toBe('+380671234567')
    }
  })

  it('rejects incomplete, foreign, non-string and absurd input', () => {
    for (const raw of [
      '',
      '067123456', // 9 digits
      '+3806712345678', // 13 digits
      '+48671234567', // not Ukraine
      '0071234567', // code starting with 0
      'abc',
      '1'.repeat(40),
      12345678901,
      null,
      undefined,
    ]) {
      expect(normalizeUaPhone(raw)).toBeNull()
    }
  })
})

describe('form → lead type', () => {
  it('maps every site form to its DEV_CONTEXT §4 type', () => {
    expect(LEAD_FORMS).toEqual({
      footer: 'callback',
      header: 'callback',
      contacts: 'ask-about-part',
      search: 'ask-about-part',
      sto: 'sto',
      fuel: 'sto',
      buyout: 'buyout',
      'car-order': 'car-order',
      vacancy: 'vacancy',
    })
    expect(leadTypeForForm('footer')).toBe('callback')
    expect(leadTypeForForm('search')).toBe('ask-about-part')
  })

  it('service dialogs: sto and fuel → sto, buyout → buyout, car-order → car-order', () => {
    expect(leadTypeForForm('sto')).toBe('sto')
    expect(leadTypeForForm('fuel')).toBe('sto')
    expect(leadTypeForForm('buyout')).toBe('buyout')
    expect(leadTypeForForm('car-order')).toBe('car-order')
  })

  it('does not let a request pick a type or a prototype key', () => {
    expect(leadTypeForForm('callback')).toBeNull()
    expect(leadTypeForForm('ask-about-part')).toBeNull()
    expect(leadTypeForForm('toString')).toBeNull()
    expect(leadTypeForForm(undefined)).toBeNull()
  })
})

describe('validateLead', () => {
  it('accepts a footer callback with the phone only', () => {
    expect(validateLead({ form: 'footer', phone: '+380671234567' })).toEqual({
      ok: true,
      lead: { form: 'footer', type: 'callback', phone: '+380671234567' },
    })
  })

  it('requires a valid phone', () => {
    expect(validateLead({ form: 'footer' })).toEqual({ ok: false, error: 'phone' })
    expect(validateLead({ form: 'header', name: 'Іван', phone: '+38067' })).toEqual({
      ok: false,
      error: 'phone',
    })
  })

  it('rejects an unknown form and non-object input', () => {
    expect(validateLead({ form: 'admin', phone: '0671234567' })).toEqual({
      ok: false,
      error: 'form',
    })
    expect(validateLead(null)).toEqual({ ok: false, error: 'form' })
    expect(validateLead('footer')).toEqual({ ok: false, error: 'form' })
  })

  it('requires «Що шукаєте» on the ask-about-part forms', () => {
    expect(validateLead({ form: 'contacts', phone: '0671234567', what: '  ' })).toEqual({
      ok: false,
      error: 'what',
    })
  })

  it('caps field lengths', () => {
    expect(validateLead({ form: 'header', phone: '0671234567', name: 'я'.repeat(101) })).toEqual({
      ok: false,
      error: 'too_long',
    })
    expect(validateLead({ form: 'contacts', phone: '0671234567', what: 'x'.repeat(1001) })).toEqual(
      { ok: false, error: 'too_long' },
    )
    expect(validateLead({ form: 'header', phone: '0671234567', name: 42 })).toEqual({
      ok: false,
      error: 'too_long',
    })
  })

  it('drops unknown keys and keeps only known, trimmed fields', () => {
    const r = validateLead({
      form: 'search',
      phone: '067 123 45 67',
      what: '  фара   ліва ',
      query: 'фара ліва',
      car: '',
      page: '/search?q=x',
      productId: 7,
      type: 'sto',
      utm: { source: 'evil' },
      photo: 1,
      website: '',
    })
    expect(r).toEqual({
      ok: true,
      lead: {
        form: 'search',
        type: 'ask-about-part',
        phone: '+380671234567',
        what: 'фара ліва',
        query: 'фара ліва',
        page: '/search?q=x',
        productId: 7,
      },
    })
  })

  it('ignores a page that is not a site path and a bad product id', () => {
    const r = validateLead({
      form: 'footer',
      phone: '0671234567',
      page: 'https://evil.example/',
      productId: -1,
    })
    expect(r).toEqual({
      ok: true,
      lead: { form: 'footer', type: 'callback', phone: '+380671234567' },
    })
  })
})

describe('bot trap', () => {
  it('is tripped by any non-empty value', () => {
    expect(isHoneypotFilled({ website: 'http://spam' })).toBe(true)
    expect(isHoneypotFilled({ website: '' })).toBe(false)
    expect(isHoneypotFilled({ website: '   ' })).toBe(false)
    expect(isHoneypotFilled({})).toBe(false)
  })
})

describe('buildLeadMessage', () => {
  it('lists car and what; adds the query only when it differs', () => {
    expect(
      buildLeadMessage({
        form: 'contacts',
        type: 'ask-about-part',
        phone: '+380671234567',
        car: 'Ford Ranger 2009',
        what: 'фара ліва',
      }),
    ).toBe('Авто: Ford Ranger 2009\nЩо шукає: фара ліва')
    expect(
      buildLeadMessage({
        form: 'search',
        type: 'ask-about-part',
        phone: '+380671234567',
        what: 'фара ліва',
        query: 'фара ліва',
      }),
    ).toBe('Що шукає: фара ліва')
    expect(
      buildLeadMessage({
        form: 'search',
        type: 'ask-about-part',
        phone: '+380671234567',
        what: 'фара ліва L200',
        query: 'фара',
      }),
    ).toBe('Що шукає: фара ліва L200\nПошуковий запит: фара')
    expect(buildLeadMessage({ form: 'footer', type: 'callback', phone: '+380671234567' })).toBe(
      undefined,
    )
  })
})

describe('service dialogs (STAGE_SERVICE_DIALOGS)', () => {
  const P = '0671234567'
  const E164 = '+380671234567'

  it('sto: phone only is enough; car and the multi-line field are optional', () => {
    expect(validateLead({ form: 'sto', phone: P })).toEqual({
      ok: true,
      lead: { form: 'sto', type: 'sto', phone: E164 },
    })
    const r = validateLead({
      form: 'sto',
      phone: P,
      name: ' Іван ',
      car: ' Mitsubishi  L200 2010 ',
      comment: 'Заміна  зчеплення\r\n\n\n\nі ТО ',
    })
    expect(r).toEqual({
      ok: true,
      lead: {
        form: 'sto',
        type: 'sto',
        phone: E164,
        name: 'Іван',
        car: 'Mitsubishi L200 2010',
        comment: 'Заміна зчеплення\n\nі ТО',
      },
    })
    if (!r.ok) throw new Error('unreachable')
    expect(buildLeadMessage(r.lead)).toBe(
      'Послуга: Запис на СТО\nАвто: Mitsubishi L200 2010\nКоментар: Заміна зчеплення\n\nі ТО',
    )
  })

  it('fuel: an sto lead with its own service line', () => {
    const r = validateLead({ form: 'fuel', phone: P, comment: 'Не заводиться' })
    expect(r).toEqual({
      ok: true,
      lead: { form: 'fuel', type: 'sto', phone: E164, comment: 'Не заводиться' },
    })
    if (!r.ok) throw new Error('unreachable')
    expect(buildLeadMessage(r.lead)).toBe(
      'Послуга: Ремонт паливної апаратури\nКоментар: Не заводиться',
    )
    expect(buildLeadMessage({ form: 'fuel', type: 'sto', phone: E164 })).toBe(
      'Послуга: Ремонт паливної апаратури',
    )
  })

  it('buyout: the car is required', () => {
    expect(validateLead({ form: 'buyout', phone: P })).toEqual({ ok: false, error: 'car' })
    expect(validateLead({ form: 'buyout', phone: P, car: '   ' })).toEqual({
      ok: false,
      error: 'car',
    })
    const r = validateLead({
      form: 'buyout',
      phone: P,
      car: 'Nissan Navara 2008',
      comment: 'Битий',
    })
    expect(r).toEqual({
      ok: true,
      lead: {
        form: 'buyout',
        type: 'buyout',
        phone: E164,
        car: 'Nissan Navara 2008',
        comment: 'Битий',
      },
    })
    if (!r.ok) throw new Error('unreachable')
    expect(buildLeadMessage(r.lead)).toBe(
      'Послуга: Викуп авто на розбірку\nАвто: Nissan Navara 2008\nКоментар: Битий',
    )
  })

  it('car-order: the car wanted is required; budget goes to its own line', () => {
    expect(validateLead({ form: 'car-order', phone: P, budget: '15000$' })).toEqual({
      ok: false,
      error: 'car',
    })
    const r = validateLead({
      form: 'car-order',
      phone: P,
      car: 'Ford Ranger',
      budget: ' 15 000 $ ',
    })
    expect(r).toEqual({
      ok: true,
      lead: {
        form: 'car-order',
        type: 'car-order',
        phone: E164,
        car: 'Ford Ranger',
        budget: '15 000 $',
      },
    })
    if (!r.ok) throw new Error('unreachable')
    expect(buildLeadMessage(r.lead)).toBe(
      'Послуга: Пригін авто під замовлення\nАвто: Ford Ranger\nБюджет: 15 000 $',
    )
  })

  it('phone is required on every service form', () => {
    for (const form of ['sto', 'fuel', 'buyout', 'car-order']) {
      expect(validateLead({ form, car: 'Ford Ranger', phone: '067' })).toEqual({
        ok: false,
        error: 'phone',
      })
    }
  })

  it('caps: car 200, multi-line 1000, budget 100', () => {
    const base = { form: 'buyout', phone: P }
    expect(validateLead({ ...base, car: 'x'.repeat(200) }).ok).toBe(true)
    expect(validateLead({ ...base, car: 'x'.repeat(201) })).toEqual({
      ok: false,
      error: 'too_long',
    })
    expect(validateLead({ ...base, car: 'a', comment: 'x'.repeat(1000) }).ok).toBe(true)
    expect(validateLead({ ...base, car: 'a', comment: 'x'.repeat(1001) })).toEqual({
      ok: false,
      error: 'too_long',
    })
    const order = { form: 'car-order', phone: P, car: 'Ford Ranger' }
    expect(validateLead({ ...order, budget: 'x'.repeat(100) }).ok).toBe(true)
    expect(validateLead({ ...order, budget: 'x'.repeat(101) })).toEqual({
      ok: false,
      error: 'too_long',
    })
    expect(validateLead({ ...order, comment: 42 })).toEqual({ ok: false, error: 'too_long' })
  })
})

describe('parseUtmCookie', () => {
  it('keeps the five utm keys and drops the rest', () => {
    const raw = encodeURIComponent(JSON.stringify({ source: 'google', medium: 'cpc', x: 'y' }))
    expect(parseUtmCookie(raw)).toEqual({ source: 'google', medium: 'cpc' })
    expect(parseUtmCookie('not json')).toBeUndefined()
    expect(parseUtmCookie(undefined)).toBeUndefined()
  })
})
