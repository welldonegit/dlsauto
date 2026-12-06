import { beforeEach, describe, expect, it, vi } from 'vitest'

// unstable_cache(fn) → fn (passthrough), so the cached reader runs directly.
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}))

const find = vi.fn()
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => ({ find }) }))

import { getNewArrivalCards, getVehicleCards } from './index'

const prod = (id: number, modelId: number) => ({
  id,
  sku: `SKU-${id}`,
  slug: `p-${id}`,
  name: `P${id}`,
  price: 100,
  model: { id: modelId, name: 'Ranger', slug: 'ranger', brand: 7 },
  photos: [],
  status: 'in_stock',
  quantity: 1,
  category: { id: 3, name: 'Двигуни' },
})

/**
 * Home blocks cache card data, not product docs (render fix A1, 06.12). The
 * queries are narrowed to depth 1 + the card's fields; a model without in-stock
 * parts gets no tab.
 */
describe('getVehicleCards', () => {
  beforeEach(() => {
    find.mockReset()
  })

  it('queries models at depth 0 and products at depth 1 with a card select', async () => {
    find.mockImplementation(async (args: { collection: string; where: unknown }) => {
      if (args.collection === 'models')
        return {
          docs: [
            { id: 24, name: 'Ranger', slug: 'ranger', yearFrom: 2006, yearTo: 2012, brand: 7 },
            { id: 25, name: 'Navara', slug: 'navara', brand: 8 },
          ],
        }
      const modelId = JSON.stringify(args.where).includes('"equals":24') ? 24 : 25
      return { docs: modelId === 24 ? [prod(1, 24), prod(2, 24)] : [] }
    })
    const groups = await getVehicleCards('pickup', 'uk', 12)

    const modelsCall = find.mock.calls.find((c) => c[0].collection === 'models')![0]
    expect(modelsCall.depth).toBe(0)
    const prodCall = find.mock.calls.find((c) => c[0].collection === 'products')![0]
    expect(prodCall.depth).toBe(1)
    expect(prodCall.limit).toBe(12)
    expect(prodCall.sort).toBe('-createdAt')
    expect(Object.keys(prodCall.select)).toEqual(
      expect.arrayContaining(['photos', 'model', 'alsoFits', 'pickupPoint', 'description']),
    )

    // Navara has no in-stock parts → no tab.
    expect(groups.map((g) => g.key)).toEqual(['ranger'])
    expect(groups[0]).toMatchObject({ label: 'Ranger 2006–2012', brandId: 7 })
    expect(groups[0].cards.map((c) => c.sku)).toEqual(['SKU-1', 'SKU-2'])
    expect(groups[0].cards[0].brandId).toBe(7)
  })
})

describe('getNewArrivalCards', () => {
  beforeEach(() => {
    find.mockReset()
  })

  it('returns cards with the category name for the tabs, depth 1 + select', async () => {
    find.mockImplementation(async (args: { where: unknown }) =>
      // head query (pinned / dated) returns the part, tail backfills nothing
      JSON.stringify(args.where).includes('pinnedNew":{"equals":true')
        ? { docs: [prod(5, 24)], totalDocs: 1 }
        : { docs: [], totalDocs: 0 },
    )
    const cards = await getNewArrivalCards('uk', 15)
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ sku: 'SKU-5', cat: 'Двигуни', brandId: 7 })
    for (const c of find.mock.calls) {
      expect(c[0].depth).toBe(1)
      expect(c[0].select).toBeDefined()
    }
  })
})
