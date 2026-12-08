import { NextResponse } from 'next/server'

import { getWarehousesCached, isShippingProviderId } from '@/integrations/shipping'

/**
 * Warehouse autocomplete for the checkout (prompt §Б).
 * `?provider=np|delivery&city=<ref>&q=...&kind=branch|postomat`. The full city dictionary is cached in
 * the DB (shipping-cache) and filtered by `q` in memory. Never edge-cached.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const provider = url.searchParams.get('provider') ?? ''
  const city = url.searchParams.get('city') ?? ''
  const q = url.searchParams.get('q') ?? ''
  // «на поштомат» → lockers only; anything else → branches without lockers.
  const kind = url.searchParams.get('kind') === 'postomat' ? 'postomat' : 'branch'
  if (!isShippingProviderId(provider) || !city) {
    return NextResponse.json({ warehouses: [] }, { headers: { 'cache-control': 'no-store' } })
  }
  const warehouses = await getWarehousesCached(provider, city, q, kind)
  return NextResponse.json(
    { warehouses: warehouses.slice(0, 50) },
    { headers: { 'cache-control': 'no-store' } },
  )
}
