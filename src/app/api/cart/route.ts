import { NextResponse } from 'next/server'

import { isLocale } from '@/i18n/config'
import { cartLines } from '@/lib/cart-data'

/**
 * Cart re-check endpoint (prompt §А). The cart lives in the browser; when the
 * drawer or checkout opens we re-read the real products by SKU to refresh price
 * and availability and to mark sold/reserved lines. A plain route handler
 * (no-store) — reliable in dev + prod, never cached (cart is never cached).
 * Query: `?skus=a,b,c&locale=uk`.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const skus = (url.searchParams.get('skus') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 200)
  const localeParam = url.searchParams.get('locale') ?? 'uk'
  const locale = isLocale(localeParam) ? localeParam : 'uk'

  const lines = await cartLines(skus, locale)
  return NextResponse.json({ lines }, { headers: { 'cache-control': 'no-store' } })
}
