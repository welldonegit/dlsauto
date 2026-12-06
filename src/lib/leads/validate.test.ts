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
    })
    expect(leadTypeForForm('footer')).toBe('callback')
    expect(leadTypeForForm('search')).toBe('ask-about-part')
  })

  it('does not let a request pick a type or a prototype key', () => {
    expect(leadTypeForForm('callback')).toBeNull()
    expect(leadTypeForForm('sto')).toBeNull()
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

describe('parseUtmCookie', () => {
  it('keeps the five utm keys and drops the rest', () => {
    const raw = encodeURIComponent(JSON.stringify({ source: 'google', medium: 'cpc', x: 'y' }))
    expect(parseUtmCookie(raw)).toEqual({ source: 'google', medium: 'cpc' })
    expect(parseUtmCookie('not json')).toBeUndefined()
    expect(parseUtmCookie(undefined)).toBeUndefined()
  })
})
