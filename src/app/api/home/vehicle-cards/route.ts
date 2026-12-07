import { NextResponse } from 'next/server'

import { isLocale } from '@/i18n/config'
import { getBrands, getPage, getVehicleCards } from '@/lib/data'
import {
  brandLogoMap,
  findVehicleBlock,
  vehicleBlockSettings,
  vehicleTabCards,
} from '@/lib/homeVehicleTabs'

/**
 * Cards of one «Запчастини на пікапи / позашляховики» tab, loaded when the
 * visitor switches to it (home weight A6, 07.12): the page itself ships only the
 * tab shown on load. Query: `?body=pickup|suv&model=<tab key>&locale=uk`.
 * The block's `limit` and `pinned` are read from the home page itself (`getPage`,
 * tag pages), not from the query, so an admin edit of the block reaches this
 * endpoint on the very next request; then it reads the very `getVehicleCards`
 * entry the block renders from (tags models + products), so a price / stock
 * change is reflected on the first request after the `products` reset, the same
 * as on the page. `cards: null` — the model has no tab any more (no in-stock
 * parts) or the page has no such block. A plain route handler, like /api/favorites.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const body = url.searchParams.get('body')
  const key = url.searchParams.get('model') ?? ''
  const localeParam = url.searchParams.get('locale') ?? 'uk'
  const locale = isLocale(localeParam) ? localeParam : 'uk'
  const noStore = { 'cache-control': 'no-store' }
  if ((body !== 'pickup' && body !== 'suv') || !key) {
    return NextResponse.json({ cards: null }, { status: 400, headers: noStore })
  }

  const block = findVehicleBlock(await getPage('home', locale), body)
  if (!block) return NextResponse.json({ cards: null }, { headers: noStore })
  const { limit, pinnedIds } = vehicleBlockSettings(block, 24)
  const [groups, brands] = await Promise.all([
    getVehicleCards(body, locale, limit, pinnedIds),
    getBrands(),
  ])
  const cards = vehicleTabCards(groups, brandLogoMap(brands), key)
  // Price and stock must be current on every switch — never cache at the edge/browser.
  return NextResponse.json({ cards }, { headers: noStore })
}
