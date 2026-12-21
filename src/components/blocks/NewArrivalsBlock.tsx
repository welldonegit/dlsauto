import { getBrands, getNewArrivalCards } from '@/lib/data'
import { withBrandLogo } from '@/lib/productCard'
import { newArrivalTabs } from '@/lib/rules/newArrivalTabs'
import type { Media } from '@/payload-types'

import { getDictionary } from '@/i18n/dictionaries'

import type { BlockComponentProps } from './BlockRenderer'
import { NewArrivals, type ArrivalCard } from './NewArrivals'

/**
 * "Нові надходження" server wrapper. Loads the newest in-stock cards
 * (DEV_CONTEXT §5) and the brand-logo map, resolves the card logos, and derives
 * the category tabs from the products actually shown (`newArrivalTabs` — no
 * empty tab; no cards → no block). Hands the carousel to the client component.
 */

function logoUrl(m: number | Media | null | undefined): string | null {
  return m && typeof m === 'object' ? (m.url ?? null) : null
}

export async function NewArrivalsBlock({
  heading,
  limit,
  locale,
}: BlockComponentProps<'newArrivals'>) {
  const [cached, brands] = await Promise.all([getNewArrivalCards(locale, limit ?? 15), getBrands()])
  if (!cached.length) return null

  const logoByBrand = new Map(brands.map((b) => [b.id, logoUrl(b.logoMono)]))
  const cards: ArrivalCard[] = cached.map((c) => withBrandLogo(c, logoByBrand))

  // Tabs: «Усі» + each category that has a card, in first-seen order (no empty tab).
  const tabs = newArrivalTabs(cards, getDictionary(locale).blocks.allTab)
  if (!tabs.length) return null

  const prefix = locale === 'uk' ? '' : '/ru'
  // «Усі надходження» → «спочатку нові»: the same order as this block (§5).

  return (
    <NewArrivals
      title={heading ?? getDictionary(locale).blocks.newArrivals}
      allHref={`${prefix}/catalog?sort=new`}
      tabs={tabs}
      cards={cards}
    />
  )
}
