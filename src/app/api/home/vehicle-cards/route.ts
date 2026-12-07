import { NextResponse } from 'next/server'

import { isLocale } from '@/i18n/config'
import { getBrands, getVehicleCards } from '@/lib/data'
import { brandLogoMap, vehicleTabCards } from '@/lib/homeVehicleTabs'

/**
 * Cards of one «Запчастини на пікапи / позашляховики» tab, loaded when the
 * visitor switches to it (home weight A6, 07.12): the page itself ships only the
 * tab shown on load. Query: `?body=pickup|suv&model=<tab key>&limit=<block limit>&locale=uk`.
 * Reads the very `getVehicleCards` entry the block renders from (tags models +
 * products), so a price / stock change is reflected on the first request after
 * the `products` reset, the same as on the page. `cards: null` — the model has no
 * tab any more (no in-stock parts). A plain route handler, like /api/favorites.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const body = url.searchParams.get('body')
  const key = url.searchParams.get('model') ?? ''
  const localeParam = url.searchParams.get('locale') ?? 'uk'
  const locale = isLocale(localeParam) ? localeParam : 'uk'
  // The block's limit (Payload field: 1–40, default 24) — part of the cache key.
  const limitParam = Number(url.searchParams.get('limit') ?? 24)
  const limit = Number.isInteger(limitParam) ? Math.min(Math.max(limitParam, 1), 40) : 24
  if ((body !== 'pickup' && body !== 'suv') || !key) {
    return NextResponse.json(
      { cards: null },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    )
  }

  const [groups, brands] = await Promise.all([getVehicleCards(body, locale, limit), getBrands()])
  const cards = vehicleTabCards(groups, brandLogoMap(brands), key)
  // Price and stock must be current on every switch — never cache at the edge/browser.
  return NextResponse.json({ cards }, { headers: { 'cache-control': 'no-store' } })
}
