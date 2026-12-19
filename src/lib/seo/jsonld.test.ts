import { describe, expect, it } from 'vitest'

import { breadcrumbJsonLd, faqPageJsonLd } from '@/lib/meta'
import { getSiteUrl } from '@/lib/env'
import type { PickupPoint, Product, Review, Setting } from '@/payload-types'

import { itemListJsonLd, jsonLdHtml, productJsonLd, storeJsonLd } from './jsonld'

/** Every builder must produce an object that round-trips through JSON. */
const parses = (o: unknown) => expect(() => JSON.parse(JSON.stringify(o))).not.toThrow()

const product = (over: Partial<Product> = {}): Product =>
  ({
    id: 7,
    name: 'Фара передня ліва Nissan Navara',
    sku: 'DLS-1',
    price: 3200,
    conditionLabel: 'used_checked',
    oem: [{ number: '26060-EB70A' }],
    model: { id: 1, name: 'Navara', brand: { id: 1, name: 'Nissan' } },
    photos: [{ id: 1, url: '/m/a.jpg', sizes: { card: { url: '/m/a-card.jpg' } } }],
    ...over,
  }) as unknown as Product

describe('productJsonLd', () => {
  it('builds Product + Offer with condition, sku, mpn, brand and image', () => {
    const ld = productJsonLd({
      product: product(),
      availability: 'in_stock',
      canonicalPath: '/product/x-DLS-1',
    })
    parses(ld)
    expect(ld['@type']).toBe('Product')
    expect(ld.sku).toBe('DLS-1')
    expect(ld.mpn).toBe('26060-EB70A')
    expect((ld.brand as Record<string, unknown>).name).toBe('Nissan')
    // Stage 8a §6: image URLs in structured data are absolute.
    expect(ld.image).toEqual([`${getSiteUrl()}/m/a-card.jpg`])
    const offer = ld.offers as Record<string, unknown>
    expect(offer.priceCurrency).toBe('UAH')
    expect(offer.itemCondition).toBe('https://schema.org/UsedCondition')
    expect(offer.availability).toBe('https://schema.org/InStock')
    expect(String(offer.url)).toContain('/product/x-DLS-1')
    // SEO C1: the shop is the seller — the same node as the Organization.
    expect(offer.seller).toEqual({
      '@type': 'Organization',
      '@id': `${getSiteUrl()}/#organization`,
      name: 'DLSAuto',
      url: getSiteUrl(),
    })
  })

  it('maps availability sold → SoldOut and new → NewCondition', () => {
    const sold = productJsonLd({
      product: product({ conditionLabel: 'new' }),
      availability: 'sold',
      canonicalPath: '/p',
    })
    const offer = sold.offers as Record<string, unknown>
    expect(offer.availability).toBe('https://schema.org/SoldOut')
    expect(offer.itemCondition).toBe('https://schema.org/NewCondition')
  })

  it('«Стара ціна» → StrikethroughPrice priceSpecification, only on sale and in stock', () => {
    const sale = product({ price: 900, oldPrice: 1000, onSale: true })
    const offer = productJsonLd({ product: sale, availability: 'in_stock', canonicalPath: '/p' })
      .offers as Record<string, unknown>
    expect(offer.price).toBe(900)
    expect(offer.priceType).toBeUndefined()
    expect(offer.priceSpecification).toEqual({
      '@type': 'UnitPriceSpecification',
      priceType: 'https://schema.org/StrikethroughPrice',
      price: 1000,
      priceCurrency: 'UAH',
    })
    const none = (p: Product, a: 'in_stock' | 'sold' | 'reserved' = 'in_stock') =>
      (
        productJsonLd({ product: p, availability: a, canonicalPath: '/p' }).offers as Record<
          string,
          unknown
        >
      ).priceSpecification
    expect(none(sale, 'sold')).toBeUndefined()
    expect(none(sale, 'reserved')).toBeUndefined()
    expect(none(product({ price: 1200, oldPrice: 1000, onSale: false }))).toBeUndefined()
    expect(none(product({ price: 900 }))).toBeUndefined()
  })

  it('reserved → OutOfStock', () => {
    const r = productJsonLd({ product: product(), availability: 'reserved', canonicalPath: '/p' })
    expect((r.offers as Record<string, unknown>).availability).toBe('https://schema.org/OutOfStock')
  })

  it('adds AggregateRating + Review only when reviews exist', () => {
    const none = productJsonLd({
      product: product(),
      availability: 'in_stock',
      canonicalPath: '/p',
    })
    expect(none.aggregateRating).toBeUndefined()

    const reviews = {
      average: 4.6,
      count: 3,
      reviews: [{ id: 1, author: 'Іван', rating: 5, text: 'Супер' }] as unknown as Review[],
    }
    const withR = productJsonLd({
      product: product(),
      availability: 'in_stock',
      canonicalPath: '/p',
      reviews,
    })
    parses(withR)
    expect((withR.aggregateRating as Record<string, unknown>).ratingValue).toBe(4.6)
    expect((withR.aggregateRating as Record<string, unknown>).reviewCount).toBe(3)
    expect(Array.isArray(withR.review)).toBe(true)
    expect(((withR.review as unknown[])[0] as Record<string, unknown>)['@type']).toBe('Review')
  })
})

describe('itemListJsonLd', () => {
  it('builds an ItemList with positioned ListItems', () => {
    const ld = itemListJsonLd([
      { name: 'A', path: '/product/a' },
      { name: 'B', path: '/product/b' },
    ])
    parses(ld)
    expect(ld['@type']).toBe('ItemList')
    expect(ld.numberOfItems).toBe(2)
    const els = ld.itemListElement as Record<string, unknown>[]
    expect(els[0].position).toBe(1)
    expect(String(els[1].url)).toContain('/product/b')
  })
})

const settings = {
  phones: [{ number: '+380 98 640 13 57' }],
  email: 'hi@dls.ua',
  messengers: { telegram: 'https://t.me/dls' },
  socials: { instagram: 'https://instagram.com/dls', telegram: null, facebook: null, tiktok: null },
} as unknown as Setting

const point = (over: Partial<PickupPoint> = {}): PickupPoint =>
  ({
    id: 1,
    name: 'Запоріжжя',
    address: 'Південне шосе, 10',
    phone: '+380 98 000 00 00',
    schedule: [
      { days: ['1', '2', '3', '4', '5'], opens: '9:00', closes: '18:00' },
      { days: ['6'], opens: '9:00', closes: '15:00' },
    ],
    mapCoords: { lat: 47.8388, lng: 35.1396 },
    isDefault: true,
    ...over,
  }) as unknown as PickupPoint

describe('storeJsonLd', () => {
  it('emits Organization + AutoPartsStore graph with geo, hours and sameAs', () => {
    const ld = storeJsonLd({ settings, points: [point()] })
    parses(ld)
    const graph = ld['@graph'] as Record<string, unknown>[]
    const org = graph[0]
    const store = graph[1]
    expect(org['@type']).toBe('Organization')
    expect(org.sameAs).toEqual(['https://t.me/dls', 'https://instagram.com/dls'])
    expect(store['@type']).toBe('AutoPartsStore')
    expect((store.address as Record<string, unknown>).streetAddress).toBe('Південне шосе, 10')
    expect((store.address as Record<string, unknown>).addressLocality).toBe('Запоріжжя')
    expect(store.geo).toBeTruthy()
    // one entry per schedule group (owner 16.12)
    const hours = store.openingHoursSpecification as Record<string, unknown>[]
    expect(hours).toEqual([
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: [
          'https://schema.org/Monday',
          'https://schema.org/Tuesday',
          'https://schema.org/Wednesday',
          'https://schema.org/Thursday',
          'https://schema.org/Friday',
        ],
        opens: '09:00',
        closes: '18:00',
      },
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['https://schema.org/Saturday'],
        opens: '09:00',
        closes: '15:00',
      },
    ])
  })

  it('carries the /warranty return policy on the Organization (С1б)', () => {
    const ld = storeJsonLd({ settings, points: [point()] })
    const org = (ld['@graph'] as Record<string, unknown>[])[0]
    const policy = org.hasMerchantReturnPolicy as Record<string, unknown>
    expect(policy).toMatchObject({
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'UA',
      returnPolicyCountry: 'UA',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: 14,
      customerRemorseReturnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
      itemDefectReturnFees: 'https://schema.org/FreeReturn',
    })
    expect(String(policy.merchantReturnLink)).toMatch(/\/warranty$/)
    // ReturnFeesCustomerResponsibility / FreeReturn take no amount (Google docs)
    expect(policy.customerRemorseReturnShippingFeesAmount).toBeUndefined()
    expect(policy.returnShippingFeesAmount).toBeUndefined()
  })

  it('omits a placeholder [...] street but keeps the city', () => {
    const ld = storeJsonLd({ settings, points: [point({ address: 'вул. [адреса]' })] })
    const store = (ld['@graph'] as Record<string, unknown>[])[1]
    const address = store.address as Record<string, unknown>
    expect(address.streetAddress).toBeUndefined()
    expect(address.addressLocality).toBe('Запоріжжя')
  })

  it('omits opening hours when the schedule has no rows', () => {
    const ld = storeJsonLd({ settings, points: [point({ schedule: [] })] })
    const store = (ld['@graph'] as Record<string, unknown>[])[1]
    expect(store.openingHoursSpecification).toBeUndefined()
  })
})

describe('breadcrumb + faq (meta.ts)', () => {
  it('BreadcrumbList positions items with absolute urls', () => {
    const ld = breadcrumbJsonLd([
      { name: 'Головна', path: '/' },
      { name: 'Каталог', path: '/catalog' },
    ])
    parses(ld)
    expect(ld['@type']).toBe('BreadcrumbList')
    const els = ld.itemListElement as Record<string, unknown>[]
    expect(els[1].position).toBe(2)
    expect(String(els[1].item)).toContain('/catalog')
  })

  it('FAQPage keeps only Q/A pairs that have both', () => {
    const ld = faqPageJsonLd([
      { question: 'Як замовити?', answer: 'Додайте в кошик' },
      { question: 'Без відповіді', answer: null },
    ])
    parses(ld)
    expect((ld.mainEntity as unknown[]).length).toBe(1)
  })
})

describe('jsonLdHtml', () => {
  it('escapes </script> in a review so it cannot close the JSON-LD tag', () => {
    const evil = '</script><script>alert(1)</script><!--'
    const ld = productJsonLd({
      product: product(),
      availability: 'in_stock',
      canonicalPath: '/p',
      reviews: {
        average: 5,
        count: 1,
        reviews: [{ id: 1, author: evil, rating: 5, text: evil }] as unknown as Review[],
      },
    })
    const html = jsonLdHtml(ld)
    expect(html).not.toContain('<')
    expect(html.toLowerCase()).not.toContain('</script')
    expect(html).toContain('\\u003c/script>')
    // Still the same JSON once parsed: the review text round-trips unchanged.
    const parsed = JSON.parse(html) as {
      review: { reviewBody: string; author: { name: string } }[]
    }
    expect(parsed.review[0].reviewBody).toBe(evil)
    expect(parsed.review[0].author.name).toBe(evil)
    expect(JSON.parse(html)).toEqual(JSON.parse(JSON.stringify(ld)))
  })
})
