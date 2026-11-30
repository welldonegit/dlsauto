import { NextResponse } from 'next/server'

import { isShippingProviderId, searchCitiesCached } from '@/integrations/shipping'

/**
 * City autocomplete for the checkout (prompt §Б). `?provider=np|delivery&q=...`.
 * Keys live in env on the server; the browser only ever sees names + refs.
 * Cached in the DB (shipping-cache); never edge-cached (depends on the key).
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const provider = url.searchParams.get('provider') ?? ''
  const q = url.searchParams.get('q') ?? ''
  if (!isShippingProviderId(provider)) {
    return NextResponse.json({ cities: [] }, { headers: { 'cache-control': 'no-store' } })
  }
  const cities = await searchCitiesCached(provider, q)
  return NextResponse.json({ cities }, { headers: { 'cache-control': 'no-store' } })
}
