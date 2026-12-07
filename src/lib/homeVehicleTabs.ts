import type { ProductCardData } from '@/components/ProductCard'
import { withBrandLogo } from '@/lib/productCard'
import type { VehicleCardGroup } from '@/lib/data'
import type { Brand, Media, Page } from '@/payload-types'
import { AUTO_FILL_LIMIT } from '@/payload/blocks'

/**
 * «Запчастини на пікапи / позашляховики» tabs (home weight A6, 07.12). The page
 * ships the cards of the tab shown on load only; the other tabs carry their
 * label / logo / count and load their cards on switch from
 * `/api/home/vehicle-cards`. Both the block and the endpoint read the same
 * `getVehicleCards` cache entry (tags models + products) and resolve the brand
 * logos the same way, so a loaded tab is exactly the card list it had before.
 */

export type VehicleTab = {
  key: string
  label: string
  logo: string | null
  /** The model's parts in stock, not the number of cards shown. */
  count: number
  /** The tab's cards, or null when they are loaded on switch. */
  cards: ProductCardData[] | null
}

function logoUrl(m: number | Media | null | undefined): string | null {
  return m && typeof m === 'object' ? (m.url ?? null) : null
}

export function brandLogoMap(brands: Brand[]): Map<number, string | null> {
  return new Map(brands.map((b) => [b.id, logoUrl(b.logoMono)]))
}

/** Tabs for the block: cards only for the tab at `initial` (the one shown on load). */
export function toVehicleTabs(
  groups: VehicleCardGroup[],
  logoByBrand: ReadonlyMap<number, string | null>,
  initial = 0,
): VehicleTab[] {
  return groups.map((g, i) => ({
    key: g.key,
    label: g.label,
    logo: g.brandId != null ? (logoByBrand.get(g.brandId) ?? null) : null,
    count: g.count,
    cards: i === initial ? g.cards.map((c) => withBrandLogo(c, logoByBrand)) : null,
  }))
}

/** One tab's cards for the endpoint; null when the model has no tab (no in-stock parts). */
export function vehicleTabCards(
  groups: VehicleCardGroup[],
  logoByBrand: ReadonlyMap<number, string | null>,
  key: string,
): ProductCardData[] | null {
  const g = groups.find((x) => x.key === key)
  return g ? g.cards.map((c) => withBrandLogo(c, logoByBrand)) : null
}

type VehicleBlock = Extract<
  NonNullable<Page['layout']>[number],
  { blockType: 'pickupsParts' | 'suvsParts' }
>

/**
 * The block's own settings the tabs are built from: `limit` (empty → the field's
 * default, `AUTO_FILL_LIMIT`) and the pinned product ids, in order.
 */
export function vehicleBlockSettings(block: Pick<VehicleBlock, 'limit' | 'pinned'>): {
  limit: number
  pinnedIds: number[]
} {
  const pinnedIds = (block.pinned ?? []).map((p) => (typeof p === 'object' ? p.id : p))
  return { limit: block.limit ?? AUTO_FILL_LIMIT.default, pinnedIds }
}

/**
 * The page's block of a body type (the first one), for the endpoint: it reads the
 * block's current `limit` / `pinned` from the page, not from the query, so an admin
 * edit reaches the tabs loaded on switch on the very next request.
 */
export function findVehicleBlock(
  page: Pick<Page, 'layout'> | null,
  body: 'pickup' | 'suv',
): VehicleBlock | null {
  const type = body === 'pickup' ? 'pickupsParts' : 'suvsParts'
  const b = (page?.layout ?? []).find((x) => x.blockType === type)
  return (b as VehicleBlock | undefined) ?? null
}
