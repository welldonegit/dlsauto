import { NextResponse } from 'next/server'

import { isLocale } from '@/i18n/config'
import { getSuggestions } from '@/lib/data'

/**
 * Autocomplete endpoint (DEV_CONTEXT §7): `?q=…&locale=uk` → up to 8 suggestions
 * (products, models, categories). Called from the header search with a 150 ms
 * debounce from 3 characters. The data layer caches by product/model/category
 * tags, so an admin edit is reflected on the next request. A route handler (not a
 * server action) keeps it reliable in dev + prod.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
  const localeParam = url.searchParams.get('locale') ?? 'uk'
  const locale = isLocale(localeParam) ? localeParam : 'uk'

  const items = q.length >= 3 ? await getSuggestions(q, locale) : []
  return NextResponse.json({ items }, { headers: { 'cache-control': 'no-store' } })
}
