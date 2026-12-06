import { getBrands, getNewArrivalCards } from '@/lib/data'
import { withBrandLogo } from '@/lib/productCard'
import type { Media } from '@/payload-types'

import type { BlockComponentProps } from './BlockRenderer'
import { NewArrivals, type ArrivalCard } from './NewArrivals'

/**
 * "Нові надходження" server wrapper. Loads the newest in-stock cards
 * (DEV_CONTEXT §5) and the brand-logo map, resolves the card logos, and derives
 * the category tabs from the products actually shown. Hands the carousel to the
 * client component.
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

  // Tabs: "Усі" + each category present, in first-seen order.
  const seen = new Set<string>()
  const tabs = [{ key: 'all', label: 'Усі' }]
  for (const c of cards) {
    if (c.cat && !seen.has(c.cat)) {
      seen.add(c.cat)
      tabs.push({ key: c.cat, label: c.cat })
    }
  }

  const prefix = locale === 'uk' ? '' : '/ru'
  // «Усі надходження» → «спочатку нові»: the same order as this block (§5).

  return (
    <NewArrivals
      title={heading ?? 'Нові надходження'}
      allHref={`${prefix}/catalog?sort=new`}
      tabs={tabs}
      cards={cards}
    />
  )
}
