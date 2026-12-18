import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { ProductCardData } from '@/components/ProductCard'

import {
  LEAD_EVENT_FORMS,
  trackAddToCart,
  trackBeginCheckout,
  trackGenerateLead,
  trackPurchase,
  trackSearch,
  trackSelectSuggestion,
  trackViewItem,
  trackViewItemList,
} from './analytics'
import { LEAD_FORMS } from './leads/validate'

type W = { dataLayer?: Record<string, unknown>[] }
const g = globalThis as unknown as { window?: W }
const layer = () => g.window?.dataLayer ?? []

beforeEach(() => {
  g.window = {}
})
afterEach(() => {
  delete g.window
})

const card = (over: Partial<ProductCardData> = {}): ProductCardData =>
  ({
    id: 'FR06-0003',
    sku: 'FR06-0003',
    href: '/product/x-FR06-0003',
    name: 'Генератор Ford Ranger',
    oem: null,
    price: 5589,
    model: 'Ranger 2006–2012',
    category: 'Навісні агрегати',
    status: 'in_stock',
    photos: [''],
    city: 'Запоріжжя',
    specs: [],
    ...over,
  }) as ProductCardData

describe('dataLayer — GA4 ecommerce for GTM (polish 2)', () => {
  it('every ecommerce push is preceded by { ecommerce: null } and nested in `ecommerce`', () => {
    trackViewItem(card())
    trackAddToCart({ sku: 'FR06-0003', name: 'Генератор', price: 5589, qty: 1 })
    trackBeginCheckout([{ sku: 'A', name: 'a', price: 100, qty: 2 }])
    const l = layer()
    expect(l).toHaveLength(6)
    for (let i = 0; i < l.length; i += 2) {
      expect(l[i]).toEqual({ ecommerce: null })
      expect(l[i + 1]).toHaveProperty('event')
      expect(l[i + 1]).toHaveProperty('ecommerce')
      expect(l[i + 1]).not.toHaveProperty('items')
    }
    expect(l.filter((e) => 'event' in e).map((e) => e.event)).toEqual([
      'view_item',
      'add_to_cart',
      'begin_checkout',
    ])
  })

  it('item_id is the article, item_category the category, currency UAH', () => {
    trackViewItemList('new-arrivals', 'Новинки', [card({ id: 'FR06-0003' })])
    trackAddToCart({
      sku: 'FR06-0003',
      name: 'Генератор',
      price: 5589,
      qty: 1,
      category: 'Навісні агрегати',
      model: 'Ranger 2006–2012',
    })
    const list = layer()[1].ecommerce as { items: Record<string, unknown>[] }
    expect(list.items[0]).toMatchObject({
      item_id: 'FR06-0003',
      item_category: 'Навісні агрегати',
      index: 0,
    })
    expect(layer()[3]).toEqual({
      event: 'add_to_cart',
      ecommerce: {
        currency: 'UAH',
        value: 5589,
        items: [
          {
            item_id: 'FR06-0003',
            item_name: 'Генератор',
            price: 5589,
            quantity: 1,
            item_category: 'Навісні агрегати',
            item_variant: 'Ranger 2006–2012',
          },
        ],
      },
    })
  })

  it('purchase carries transaction_id = order number and value of the parts', () => {
    trackPurchase('DLS-100010', [
      { sku: 'A', name: 'a', price: 1000, qty: 1, category: 'КПП' },
      { sku: 'B', name: 'b', price: 250, qty: 2 },
    ])
    expect(layer()[0]).toEqual({ ecommerce: null })
    expect(layer()[1]).toMatchObject({
      event: 'purchase',
      ecommerce: { transaction_id: 'DLS-100010', currency: 'UAH', value: 1500, shipping: 0 },
    })
  })

  it('a search suggestion is identified by the article', () => {
    trackSelectSuggestion({ sku: 'HLX05-0006', name: 'КПП Hilux', price: 10000 })
    expect((layer()[1].ecommerce as { items: unknown[] }).items[0]).toMatchObject({
      item_id: 'HLX05-0006',
    })
  })

  it('search is not an ecommerce event — no clearing push', () => {
    trackSearch('генератор')
    expect(layer()).toEqual([{ event: 'search', search_term: 'генератор' }])
  })
})

describe('generate_lead (owner 18.12)', () => {
  it('every client lead form counts, a vacancy reply does not', () => {
    const counted = Object.keys(LEAD_FORMS).filter((f) => f !== 'vacancy')
    expect([...LEAD_EVENT_FORMS].sort()).toEqual(counted.sort())
    for (const f of counted) trackGenerateLead(f)
    trackGenerateLead('vacancy')
    expect(layer()).toHaveLength(counted.length)
    expect(layer()[0]).toEqual({ event: 'generate_lead', lead_source: counted[0] })
  })
})
