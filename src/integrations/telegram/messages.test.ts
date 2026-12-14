import { describe, expect, it } from 'vitest'

import { TELEGRAM_MAX } from './html'
import {
  kyivDateTime,
  leadMessage,
  leadPhotosCaption,
  leadTypeLabel,
  money,
  orderMessage,
  positions,
  reviewMessage,
  utmLine,
} from './messages'

// 13:38 Kyiv (UTC+2 in December).
const AT = new Date('2026-12-08T11:38:00Z')

describe('helpers', () => {
  it('Kyiv time, summer and winter', () => {
    expect(kyivDateTime(AT)).toBe('08.12.2026, 13:38 (Київ)')
    expect(kyivDateTime(new Date('2026-07-01T21:05:00Z'))).toBe('02.07.2026, 00:05 (Київ)')
  })
  it('money, positions', () => {
    expect(money(12500)).toBe('12 500 ₴')
    expect(money(999.5)).toBe('999,50 ₴')
    expect([1, 2, 5, 11, 21, 22, 25].map(positions)).toEqual([
      '1 позиція',
      '2 позиції',
      '5 позицій',
      '11 позицій',
      '21 позиція',
      '22 позиції',
      '25 позицій',
    ])
  })
  it('UTM in one line; no marks → no line', () => {
    expect(utmLine({ source: 'google', medium: 'cpc', campaign: 'winter' })).toBe(
      'UTM: google / cpc / winter',
    )
    expect(utmLine({ source: 'fb' })).toBe('UTM: fb / — / —')
    expect(utmLine({ term: 'x' })).toBeNull()
    expect(utmLine(undefined)).toBeNull()
  })
})

describe('orderMessage', () => {
  const base = {
    number: 'DLS-100004',
    createdAt: AT,
    customer: { name: 'Іван', phone: '+380671234567', email: 'ivan@example.com' },
    delivery: {
      carrier: 'Нова пошта',
      kind: 'branch' as const,
      city: 'Київ',
      point: 'Відділення №12',
    },
    payment: { label: 'Передплата на рахунок', prepayment: 500 },
    comment: 'Зателефонуйте після 18:00',
    items: [
      { name: 'Фара права', sku: 'FR06-0001', qty: 1, price: 4500 },
      { name: 'Генератор', sku: 'NV40-0012', qty: 2, price: 4000 },
    ],
    total: 12500,
    utm: { source: 'google', medium: 'cpc', campaign: 'winter' },
    adminUrl: 'https://dlsauto.com.ua/admin/collections/orders/4',
  }

  it('full text', () => {
    expect(orderMessage(base)).toBe(
      [
        '<b>Замовлення № DLS-100004</b>',
        '08.12.2026, 13:38 (Київ)',
        '',
        'Імʼя: Іван',
        'Телефон: +380671234567',
        'Email: ivan@example.com',
        'Доставка: Нова пошта, відділення — Київ, Відділення №12',
        'Оплата: Передплата на рахунок, передплата 500 ₴',
        'Коментар: Зателефонуйте після 18:00',
        '',
        'Товари:',
        '— Фара права · FR06-0001 × 1 — 4 500 ₴',
        '— Генератор · NV40-0012 × 2 — 8 000 ₴',
        'Разом: 2 позиції, 12 500 ₴',
        'UTM: google / cpc / winter',
        '<a href="https://dlsauto.com.ua/admin/collections/orders/4">Відкрити в адмінці</a>',
      ].join('\n'),
    )
  })

  it('pickup, locker, door; no email / comment / UTM / prepayment → no lines', () => {
    const lean = {
      ...base,
      customer: { name: 'Іван', phone: '+380671234567' },
      payment: { label: 'При отриманні' },
      comment: undefined,
      utm: undefined,
    }
    const pickup = orderMessage({
      ...lean,
      delivery: { carrier: 'Самовивіз', kind: 'pickup', point: 'Склад, вул. Промислова 1' },
    })
    expect(pickup).toContain('Доставка: Самовивіз — Склад, вул. Промислова 1')
    expect(pickup).not.toMatch(/Email|Коментар|UTM|передплата/)
    expect(pickup).toContain('Оплата: При отриманні\n')
    expect(
      orderMessage({
        ...lean,
        delivery: { carrier: 'Нова пошта', kind: 'locker', city: 'Львів', point: 'Поштомат №5' },
      }),
    ).toContain('Доставка: Нова пошта, поштомат — Львів, Поштомат №5')
    expect(
      orderMessage({
        ...lean,
        delivery: { carrier: 'Нова пошта', kind: 'door', city: 'Дніпро', point: 'вул. Січова, 3' },
      }),
    ).toContain('Доставка: Нова пошта, адреса — Дніпро, вул. Січова, 3')
  })

  it('escapes what the customer typed', () => {
    const out = orderMessage({
      ...base,
      customer: { name: '<script>x</script>', phone: '+380671234567', email: 'a&b@x.ua' },
      comment: '<a href="evil">клік</a>',
      utm: { source: '<b>', medium: 'm', campaign: 'c' },
    })
    expect(out).toContain('Імʼя: &lt;script&gt;x&lt;/script&gt;')
    expect(out).toContain('Email: a&amp;b@x.ua')
    expect(out).toContain('Коментар: &lt;a href=&quot;evil&quot;&gt;клік&lt;/a&gt;')
    expect(out).toContain('UTM: &lt;b&gt; / m / c')
    expect(out).not.toContain('<script>')
  })

  it('a huge comment is shortened with «…», items and the admin link stay', () => {
    const out = orderMessage({ ...base, comment: '<'.repeat(6000) })
    expect(out.length).toBeLessThanOrEqual(TELEGRAM_MAX)
    expect(out).toMatch(/Коментар: (&lt;)+…\n/)
    expect(out).toContain('Разом: 2 позиції, 12 500 ₴')
    expect(out.endsWith('Відкрити в адмінці</a>')).toBe(true)
  })
})

describe('leadMessage', () => {
  const base = {
    createdAt: AT,
    type: 'ask-about-part' as const,
    name: 'Олег',
    phone: '+380501112233',
    message: 'Авто: Navara D40\nЩо шукає: генератор',
    product: {
      name: 'Генератор',
      sku: 'NV40-0012',
      url: 'https://dlsauto.com.ua/product/generator-NV40-0012',
    },
    photoCount: 2,
    pageUrl: 'https://dlsauto.com.ua/product/generator-NV40-0012',
    utm: { source: 'fb', medium: 'social', campaign: 'navara' },
    adminUrl: 'https://dlsauto.com.ua/admin/collections/leads/45',
  }

  it('full text', () => {
    expect(leadMessage(base)).toBe(
      [
        '<b>Заявка: Запитати про деталь</b>',
        '08.12.2026, 13:38 (Київ)',
        '',
        'Імʼя: Олег',
        'Телефон: +380501112233',
        'Повідомлення:',
        'Авто: Navara D40',
        'Що шукає: генератор',
        'Товар: <a href="https://dlsauto.com.ua/product/generator-NV40-0012">Генератор</a> · NV40-0012',
        'Фото: 2',
        'Сторінка: <a href="https://dlsauto.com.ua/product/generator-NV40-0012">https://dlsauto.com.ua/product/generator-NV40-0012</a>',
        'UTM: fb / social / navara',
        '<a href="https://dlsauto.com.ua/admin/collections/leads/45">Відкрити в адмінці</a>',
      ].join('\n'),
    )
  })

  it('callback with phone only — no empty lines for missing parts', () => {
    expect(
      leadMessage({
        createdAt: AT,
        type: 'callback',
        phone: '+380501112233',
        photoCount: 0,
        adminUrl: 'https://x.ua/admin/collections/leads/1',
      }),
    ).toBe(
      [
        '<b>Заявка: Замовити дзвінок</b>',
        '08.12.2026, 13:38 (Київ)',
        '',
        'Телефон: +380501112233',
        '<a href="https://x.ua/admin/collections/leads/1">Відкрити в адмінці</a>',
      ].join('\n'),
    )
  })

  it('every lead type reads as people say it', () => {
    expect(leadTypeLabel('sto', 'Послуга: Запис на СТО')).toBe('Запис на СТО')
    expect(leadTypeLabel('sto', 'Послуга: Ремонт паливної апаратури\nАвто: x')).toBe(
      'Ремонт паливної апаратури',
    )
    expect(leadTypeLabel('buyout')).toBe('Викуп авто')
    expect(leadTypeLabel('car-order')).toBe('Пригін авто')
    expect(leadTypeLabel('vacancy')).toBe('Відгук на вакансію')
  })

  it('escapes the message and a hostile product name / link', () => {
    const out = leadMessage({
      ...base,
      name: 'A & B',
      message: '</b><i>hi',
      product: { name: '<Фара>', sku: 'X"1', url: 'https://x.ua/?a=1&b=2' },
    })
    expect(out).toContain('Імʼя: A &amp; B')
    expect(out).toContain('Повідомлення:\n&lt;/b&gt;&lt;i&gt;hi')
    expect(out).toContain('Товар: <a href="https://x.ua/?a=1&amp;b=2">&lt;Фара&gt;</a> · X&quot;1')
  })
})

describe('reviewMessage', () => {
  const base = {
    createdAt: AT,
    rating: 4,
    author: 'Марія',
    text: 'Все прийшло швидко.',
    phone: '+380931234567',
    product: {
      name: 'Фара права',
      sku: 'FR06-0001',
      url: 'https://dlsauto.com.ua/product/fara-FR06-0001',
    },
    adminUrl: 'https://dlsauto.com.ua/admin/collections/reviews/7',
  }

  it('full text', () => {
    expect(reviewMessage(base)).toBe(
      [
        '<b>Відгук ★★★★☆ 4/5</b>',
        'Чекає модерації',
        '08.12.2026, 13:38 (Київ)',
        '',
        'Імʼя: Марія',
        'Телефон: +380931234567',
        'Товар: <a href="https://dlsauto.com.ua/product/fara-FR06-0001">Фара права</a> · FR06-0001',
        'Текст:',
        'Все прийшло швидко.',
        '<a href="https://dlsauto.com.ua/admin/collections/reviews/7">Відкрити в адмінці</a>',
      ].join('\n'),
    )
  })

  it('no phone, no product → no lines; text escaped', () => {
    const out = reviewMessage({
      ...base,
      phone: undefined,
      product: undefined,
      rating: 5,
      text: '1 < 2 & "ok"',
    })
    expect(out).toContain('<b>Відгук ★★★★★ 5/5</b>')
    expect(out).not.toMatch(/Телефон|Товар/)
    expect(out).toContain('Текст:\n1 &lt; 2 &amp; &quot;ok&quot;')
  })
})

describe('lead photos caption', () => {
  it('kind and number of the lead, nothing about the customer', () => {
    expect(leadPhotosCaption({ id: 42, type: 'ask-about-part', message: 'Іван, 0671234567' })).toBe(
      '<b>Фото до заявки №42</b>\nЗапитати про деталь',
    )
  })
})
