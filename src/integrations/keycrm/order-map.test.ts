import { describe, expect, it } from 'vitest'

import {
  keycrmDateTime,
  mapOrder,
  mapPayments,
  statusFromGroup,
  type OrderForSync,
} from './order-map'

/** Shape of the real local order DLS-100010 (KEYCRM_PLAN §3.1), PD replaced. */
const base: OrderForSync = {
  id: 10,
  number: 'DLS-100010',
  createdAt: '2026-12-02T17:25:04.123Z',
  customer: { name: 'Тест Покупець', phone: '+380000000000', email: '' },
  items: [{ sku: 'FR06-0003', name: 'Фара права', price: 5589, qty: 1 }],
  delivery: {
    type: 'np',
    address: 'Запоріжжя',
    warehouse: 'Відділення №1',
    warehouseRef: '1ec09d2e-e1c2-11e3-8c4a-0050568002cf',
  },
  payment: { type: 'cod', paid: false },
  totals: { total: 5589 },
  utm: null,
  comment: null,
}
const ctx = { sourceId: 5 }

describe('mapOrder', () => {
  it('maps the DLS-100010 example (np + cod)', () => {
    expect(mapOrder(base, ctx)).toEqual({
      source_id: 5,
      source_uuid: 'DLS-100010',
      ordered_at: '2026-12-02 19:25:04',
      buyer: { full_name: 'Тест Покупець', phone: '+380000000000' },
      products: [{ sku: 'FR06-0003', price: 5589, quantity: 1, name: 'Фара права' }],
      payments: [{ payment_method_id: 6, amount: 5589, status: 'not_paid' }],
      shipping: {
        delivery_service_id: 3,
        warehouse_ref: '1ec09d2e-e1c2-11e3-8c4a-0050568002cf',
        shipping_address_city: 'Запоріжжя',
        shipping_receive_point: 'Відділення №1',
      },
      manager_comment: 'Оплата: При отриманні',
    })
  })

  it('manager comment: payment line only, no site admin link (owner 08.12)', () => {
    const card = mapOrder({ ...base, payment: { type: 'card', paid: false } }, ctx)
    expect(card.manager_comment).toBe('Оплата: Карткою онлайн')
    expect(JSON.stringify(card)).not.toContain('/admin')
    const none = mapOrder({ ...base, payment: null }, ctx)
    expect(none).not.toHaveProperty('manager_comment')
  })

  it('np without a ref (typed branch / door) sends text only', () => {
    const b = mapOrder(
      { ...base, delivery: { type: 'np', address: 'Київ', warehouse: 'вул. X, 1' } },
      ctx,
    )
    expect(b.shipping).toEqual({
      delivery_service_id: 3,
      shipping_address_city: 'Київ',
      shipping_receive_point: 'вул. X, 1',
    })
  })

  it('delivery carrier → shipping_service text, no service id', () => {
    const b = mapOrder(
      { ...base, delivery: { type: 'delivery', address: 'Дніпро', warehouse: 'Склад 5' } },
      ctx,
    )
    expect(b.shipping).toEqual({
      shipping_service: 'Delivery',
      shipping_address_city: 'Дніпро',
      shipping_receive_point: 'Склад 5',
    })
  })

  // Polish 2, step 3: the Delivery branch reaches KeyCRM as text — service,
  // city, branch («name, address» from the Delivery list, as the checkout
  // stores it). The Delivery id stays out: `warehouse_ref` is a Nova Poshta
  // warehouse UUID and needs the NP service id (api.yaml).
  it('delivery: service, city and branch text; the Delivery id is not sent', () => {
    const b = mapOrder(
      {
        ...base,
        delivery: {
          type: 'delivery',
          address: 'Запоріжжя',
          warehouse: 'ЗАПОРІЖЖЯ-2, вул Космічна, 119',
          warehouseRef: '24c7dc46-a36b-e211-81e9-00155d012a15',
        },
      },
      ctx,
    )
    expect(b.shipping).toEqual({
      shipping_service: 'Delivery',
      shipping_address_city: 'Запоріжжя',
      shipping_receive_point: 'ЗАПОРІЖЖЯ-2, вул Космічна, 119',
    })
    expect(b.shipping).not.toHaveProperty('delivery_service_id')
    expect(b.shipping).not.toHaveProperty('warehouse_ref')
  })

  it('pickup → receive point = pickup point name', () => {
    const b = mapOrder({ ...base, delivery: { type: 'pickup', pointName: 'Запоріжжя' } }, ctx)
    expect(b.shipping).toEqual({
      shipping_service: 'Самовивіз',
      shipping_receive_point: 'Запоріжжя',
    })
  })

  it('passes UTM and comment, skips empty ones', () => {
    const b = mapOrder(
      { ...base, utm: { source: 'google', medium: '', campaign: 'x' }, comment: ' дзвоніть ' },
      ctx,
    )
    expect(b.marketing).toEqual({ utm_source: 'google', utm_campaign: 'x' })
    expect(b.buyer_comment).toBe('дзвоніть')
  })

  it('source_uuid is the order number (idempotency key)', () => {
    expect(mapOrder(base, ctx).source_uuid).toBe(base.number)
  })
})

describe('mapPayments (Р81)', () => {
  it('cod → 6', () => {
    expect(mapPayments('cod', 1000, false)).toEqual([
      { payment_method_id: 6, amount: 1000, status: 'not_paid' },
    ])
  })
  it('account → 7', () => {
    expect(mapPayments('account', 1000, false)[0]?.payment_method_id).toBe(7)
  })
  it('card → 2, paid when the order is paid', () => {
    expect(mapPayments('card', 1000, true)).toEqual([
      { payment_method_id: 2, amount: 1000, status: 'paid' },
    ])
  })
  it('prepayment → 7 on the prepay + 6 on the rest', () => {
    expect(mapPayments('prepayment', 9000, false, 3000)).toEqual([
      { payment_method_id: 7, amount: 3000, status: 'not_paid', description: 'Передплата' },
      {
        payment_method_id: 6,
        amount: 6000,
        status: 'not_paid',
        description: 'Залишок при отриманні',
      },
    ])
  })
  it('prepayment without an amount (or ≥ total) → one payment 7 on the total', () => {
    expect(mapPayments('prepayment', 2000, false, null)).toEqual([
      { payment_method_id: 7, amount: 2000, status: 'not_paid' },
    ])
    expect(mapPayments('prepayment', 2000, false, 3000)).toHaveLength(1)
  })
  it('unknown type → no payments', () => {
    expect(mapPayments('bitcoin', 1, false)).toEqual([])
  })
})

describe('statusFromGroup', () => {
  it('maps by group', () => {
    expect(statusFromGroup(1)).toBe('нове')
    expect(statusFromGroup(2)).toBe('в обробці')
    expect(statusFromGroup(4)).toBe('відправлено')
    expect(statusFromGroup(5)).toBe('виконано')
    expect(statusFromGroup(6)).toBe('скасовано')
    expect(statusFromGroup(99)).toBeNull()
  })
})

describe('keycrmDateTime (Kyiv wall-clock time)', () => {
  it('winter: UTC+2', () => {
    expect(keycrmDateTime('2026-12-08T17:34:10.500Z')).toBe('2026-12-08 19:34:10')
  })
  it('summer: UTC+3', () => {
    expect(keycrmDateTime('2026-07-15T21:05:00Z')).toBe('2026-07-16 00:05:00')
  })
  it('DST switch day (29.03.2026, 03:00 → 04:00)', () => {
    expect(keycrmDateTime('2026-03-29T00:59:59Z')).toBe('2026-03-29 02:59:59')
    expect(keycrmDateTime('2026-03-29T01:00:00Z')).toBe('2026-03-29 04:00:00')
  })
  it('bad input → undefined', () => {
    expect(keycrmDateTime('nope')).toBeUndefined()
  })
})
