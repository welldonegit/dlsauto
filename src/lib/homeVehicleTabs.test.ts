import { describe, expect, it } from 'vitest'

import type { VehicleCardGroup } from '@/lib/data'
import type { CachedCard } from '@/lib/productCard'
import type { Brand } from '@/payload-types'

import { brandLogoMap, toVehicleTabs, vehicleTabCards } from './homeVehicleTabs'

/**
 * Home weight A6 (07.12): the page ships the cards of the tab shown on load only;
 * the endpoint returns another tab's cards from the same cache entry. Both must
 * give exactly the list the block rendered before (same cards, same order, same
 * brand logo).
 */

const card = (sku: string, brandId: number | null): CachedCard =>
  ({ id: sku, sku, name: sku, brandId, photos: [''] }) as unknown as CachedCard

const groups: VehicleCardGroup[] = [
  {
    key: 'ranger-2006',
    label: 'Ranger 2006–2012',
    brandId: 1,
    count: 37,
    cards: [card('A', 1), card('B', 1)],
  },
  { key: 'l200-2006', label: 'L200 2006–2015', brandId: 2, count: 1, cards: [card('C', 2)] },
  {
    key: 'navara-d40',
    label: 'Navara 2005–2015',
    brandId: null,
    count: 5,
    cards: [card('D', null)],
  },
]
const brands = [
  { id: 1, logoMono: { url: '/ford.svg' } },
  { id: 2, logoMono: null },
] as unknown as Brand[]

describe('toVehicleTabs', () => {
  it('keeps every tab (label, logo, in-stock count) but cards only for the initial one', () => {
    const tabs = toVehicleTabs(groups, brandLogoMap(brands))
    expect(tabs.map((t) => [t.key, t.label, t.logo, t.count])).toEqual([
      ['ranger-2006', 'Ranger 2006–2012', '/ford.svg', 37],
      ['l200-2006', 'L200 2006–2015', null, 1],
      ['navara-d40', 'Navara 2005–2015', null, 5],
    ])
    expect(tabs[0].cards?.map((c) => c.sku)).toEqual(['A', 'B'])
    expect(tabs[0].cards?.[0].brandLogo).toBe('/ford.svg')
    expect('brandId' in (tabs[0].cards?.[0] ?? {})).toBe(false)
    expect(tabs[1].cards).toBeNull()
    expect(tabs[2].cards).toBeNull()
  })
})

describe('vehicleTabCards', () => {
  it('returns a later tab exactly as the block would have rendered it', () => {
    const map = brandLogoMap(brands)
    const all = groups.map((g) => vehicleTabCards(groups, map, g.key))
    expect(all[0]).toEqual(toVehicleTabs(groups, map)[0].cards)
    expect(all[1]?.map((c) => [c.sku, c.brandLogo])).toEqual([['C', null]])
    expect(all[2]?.map((c) => [c.sku, c.brandLogo])).toEqual([['D', null]])
  })

  it('is null for a model with no tab', () => {
    expect(vehicleTabCards(groups, brandLogoMap(brands), 'gone')).toBeNull()
  })
})
