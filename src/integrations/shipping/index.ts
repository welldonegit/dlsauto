/**
 * Shipping registry + DB dictionary cache (DEV_CONTEXT §6, prompt §Б). Picks the
 * carrier provider (Nova Poshta / Delivery) and wraps city/warehouse lookups in
 * the `shipping-cache` collection so the checkout autocomplete does not call the
 * carrier on every keystroke and survives brief outages (stale cache is served
 * if a live call fails). The worker refreshes the cache nightly (stage 6).
 * Server-side only — called from the /api/shipping route handlers.
 */
import { delivery } from '@/integrations/delivery'
import { novaposhta } from '@/integrations/novaposhta'
import { getPayloadClient } from '@/lib/payload'

import { normalizeShippingQuery } from './normalize'
import type { ShippingCity, ShippingProvider, ShippingWarehouse } from './types'

export type ShippingProviderId = 'np' | 'delivery'

const providers: Record<ShippingProviderId, ShippingProvider> = { np: novaposhta, delivery }

const TTL_MS = 7 * 24 * 60 * 60 * 1000

export function isShippingProviderId(id: string): id is ShippingProviderId {
  return id === 'np' || id === 'delivery'
}

export function getShippingProvider(id: ShippingProviderId): ShippingProvider {
  return providers[id]
}

export function isShippingConfigured(id: ShippingProviderId): boolean {
  return providers[id].isConfigured()
}

type CacheRow = { id: number | string; data: unknown; fetchedAt?: string | null }

async function readCache(key: string): Promise<CacheRow | null> {
  const payload = await getPayloadClient()
  const res = await payload.find({
    collection: 'shipping-cache',
    where: { key: { equals: key } },
    limit: 1,
    depth: 0,
  })
  return (res.docs[0] as CacheRow | undefined) ?? null
}

async function writeCache(
  key: string,
  provider: ShippingProviderId,
  kind: 'cities' | 'warehouses',
  data: ShippingCity[] | ShippingWarehouse[],
  existingId?: number | string,
): Promise<void> {
  const payload = await getPayloadClient()
  const value = { key, provider, kind, data, fetchedAt: new Date().toISOString() }
  if (existingId != null) {
    await payload.update({ collection: 'shipping-cache', id: existingId, data: value })
  } else {
    await payload.create({ collection: 'shipping-cache', data: value })
  }
}

const isFresh = (row: CacheRow | null): boolean =>
  !!row?.fetchedAt && Date.now() - Date.parse(row.fetchedAt) < TTL_MS

/** City search with DB cache (per normalized query). */
export async function searchCitiesCached(
  id: ShippingProviderId,
  query: string,
): Promise<ShippingCity[]> {
  const provider = providers[id]
  if (!provider.isConfigured()) return []
  const q = normalizeShippingQuery(query)
  if (q.length < 2) return []
  const key = `${id}:cities:${q}`
  const row = await readCache(key)
  if (isFresh(row)) return (row!.data as ShippingCity[]) ?? []
  try {
    // Send the normalized query (not the raw one) so a cache miss fetches the
    // same casing the key was built from — otherwise "ДНІПРО" and "дніпро" share
    // a key but the first fetched casing decides the stored result (owner 02.12).
    const cities = await provider.searchCities(q)
    await writeCache(key, id, 'cities', cities, row?.id)
    return cities
  } catch {
    return (row?.data as ShippingCity[]) ?? [] // serve stale on carrier failure
  }
}

/** Full warehouse dictionary for a city with DB cache; filtered by `query` in memory. */
export async function getWarehousesCached(
  id: ShippingProviderId,
  cityRef: string,
  query?: string,
): Promise<ShippingWarehouse[]> {
  const provider = providers[id]
  if (!provider.isConfigured() || !cityRef) return []
  const key = `${id}:wh:${cityRef}`
  const row = await readCache(key)
  let all: ShippingWarehouse[]
  if (isFresh(row)) {
    all = (row!.data as ShippingWarehouse[]) ?? []
  } else {
    try {
      all = await provider.getWarehouses(cityRef, undefined, { limit: 500 })
      await writeCache(key, id, 'warehouses', all, row?.id)
    } catch {
      all = (row?.data as ShippingWarehouse[]) ?? []
    }
  }
  const q = query ? normalizeShippingQuery(query) : ''
  return q ? all.filter((w) => normalizeShippingQuery(w.name).includes(q)) : all
}

export type { ShippingCity, ShippingWarehouse } from './types'
