import { describe, expect, it } from 'vitest'

import {
  cardBrandId,
  toCachedCard,
  toProductCardData,
  toVehicleCardGroup,
  withBrandLogo,
} from './productCard'
import type { Brand, Media, Model, PickupPoint, Product } from '@/payload-types'

/**
 * Home blocks («Нові надходження», «Запчастини на пікапи / позашляховики») cache
 * finished card data (render fix A1, 06.12) instead of depth-2 product docs, and
 * query products at depth 1 (`model.brand` is then a bare id). These lock in that
 * the cached card + post-cache logo lookup is exactly the card the blocks built
 * before from depth-2 docs with a `getBrands` logo resolver.
 */

const brand = { id: 7, name: 'Ford', slug: 'ford' } as unknown as Brand
const photo = (id: number, mime = 'image/webp'): Media =>
  ({
    id,
    mimeType: mime,
    url: `/api/media/file/p${id}.webp`,
    sizes: { card: { url: `/api/media/file/p${id}-card.webp` } },
  }) as unknown as Media
const model = (b: number | Brand, extra: Partial<Model> = {}): Model =>
  ({
    id: 24,
    name: 'Ranger',
    slug: 'ranger-2006',
    yearFrom: 2006,
    yearTo: 2012,
    brand: b,
    ...extra,
  }) as unknown as Model
const product = (m: Model | null, alsoFits: Model[] = []): Product =>
  ({
    id: 101,
    sku: 'FR06-0003',
    slug: 'turbina-ford-ranger',
    name: 'Турбіна',
    oem: [{ id: 'o', number: '4943873' }],
    price: 12000,
    oldPrice: 13500,
    onSale: true,
    model: m,
    alsoFits,
    warrantyDays: 14,
    status: 'in_stock',
    quantity: 1,
    inReserve: 0,
    featured: true,
    receivedAt: '2026-12-01T00:00:00.000Z',
    pinnedNew: false,
    photos: [photo(1), photo(2), photo(3, 'video/mp4')],
    pickupPoint: { id: 1, name: 'Запоріжжя' } as unknown as PickupPoint,
    specValues: [],
    specs: [{ id: 's', label: 'Об’єм', value: '2.5 л' }],
    conditionText: 'Перевірена',
    conditionLabel: 'used_checked',
    description: null,
    showDescription: true,
  }) as unknown as Product

const LOGOS = new Map<number, string | null>([[7, '/api/media/file/ford-mono.svg']])
const resolver = (id: number) => LOGOS.get(id) ?? null

describe('cardBrandId', () => {
  it('reads the badge brand at depth 2 (object) and depth 1 (bare id)', () => {
    expect(cardBrandId(product(model(brand)))).toBe(7)
    expect(cardBrandId(product(model(7)))).toBe(7)
  })
  it('falls back to the first «також підходить» model, like the badge', () => {
    expect(cardBrandId(product(null, [model(9)]))).toBe(9)
    expect(cardBrandId(product(null))).toBeNull()
  })
})

describe('cached card = the card the blocks built before', () => {
  it('depth-1 cached card + post-cache logo equals the depth-2 card with a resolver', () => {
    const before = toProductCardData(product(model(brand)), 'uk', resolver)
    const after = withBrandLogo(toCachedCard(product(model(7)), 'uk'), LOGOS)
    expect(after).toEqual(before)
    // Same key order too — the RSC payload is serialized from these objects.
    expect(Object.keys(after)).toEqual(Object.keys(before))
  })

  it('keeps extra fields (the arrivals tab category) and drops brandId', () => {
    const c = { ...toCachedCard(product(model(7)), 'ru'), cat: 'Турбіни' }
    const out = withBrandLogo(c, LOGOS)
    expect(out.cat).toBe('Турбіни')
    expect('brandId' in out).toBe(false)
    expect(out.href).toBe('/ru/product/turbina-ford-ranger-FR06-0003')
  })

  it('a brand without a logo gives null, as the old resolver did', () => {
    const out = withBrandLogo(toCachedCard(product(model(99)), 'uk'), LOGOS)
    expect(out.brandLogo).toBeNull()
  })
})

describe('toVehicleCardGroup — one pickups/SUVs tab', () => {
  it('builds key, label and brand id from a depth-0 model', () => {
    const g = toVehicleCardGroup(model(7), [product(model(7))], 'uk')
    expect(g.key).toBe('ranger-2006')
    expect(g.label).toBe('Ranger 2006–2012')
    expect(g.brandId).toBe(7)
    expect(g.cards).toHaveLength(1)
  })
  it('falls back to the id for the key and to the name without years', () => {
    const g = toVehicleCardGroup(model(7, { slug: null, yearFrom: null, yearTo: null }), [], 'uk')
    expect(g.key).toBe('24')
    expect(g.label).toBe('Ranger')
  })
})
