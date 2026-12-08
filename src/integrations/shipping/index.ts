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

import {
  MIN_CITY_QUERY,
  normalizeShippingQuery,
  warehouseMatches,
  warehousesOfKind,
} from './normalize'
import type { ShippingCity, ShippingProvider, ShippingWarehouse, WarehouseKind } from './types'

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
  if (q.length < MIN_CITY_QUERY) return []
  // `cities3` (walk 19): Nova Poshta lists «місто» first; `cities2` rows hold
  // the old order (and `cities` rows a carrier error stored as an empty list).
  const key = `${id}:cities3:${q}`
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
    // Carrier failure (providers throw, never return [] for an error): serve
    // stale, and do not store the failure as "nothing found".
    return (row?.data as ShippingCity[]) ?? []
  }
}

/** Branch number for ordering: the carrier's `number`, else the № in the text. */
function branchNo(w: ShippingWarehouse): number {
  const n = Number.parseInt(w.number ?? '', 10)
  if (Number.isFinite(n)) return n
  const m = /№\s*(\d+)/.exec(w.name)
  return m ? Number(m[1]) : Number.POSITIVE_INFINITY
}

export function byBranchNumber(a: ShippingWarehouse, b: ShippingWarehouse): number {
  return branchNo(a) - branchNo(b) || a.name.localeCompare(b.name, 'uk')
}

// One carrier load per city at a time: a first Київ load is ~17 pages, and the
// autocomplete fires on every keystroke.
const inflight = new Map<string, Promise<ShippingWarehouse[]>>()

async function loadWarehouses(
  id: ShippingProviderId,
  cityRef: string,
  key: string,
): Promise<ShippingWarehouse[]> {
  const row = await readCache(key)
  if (isFresh(row)) return (row!.data as ShippingWarehouse[]) ?? []
  let all: ShippingWarehouse[]
  try {
    all = (await providers[id].getWarehouses(cityRef)).sort(byBranchNumber)
  } catch {
    return (row?.data as ShippingWarehouse[]) ?? [] // carrier down → stale
  }
  try {
    await writeCache(key, id, 'warehouses', all, row?.id)
  } catch {
    // a failed cache write (e.g. a parallel first write) must not drop the data
  }
  return all
}

/**
 * Whole warehouse dictionary of a city (all pages, no ceiling — owner 08.12)
 * with DB cache, in branch-number order; filtered in memory by `kind`
 * (branches without parcel lockers / lockers only, walk 19a) and `query`.
 */
export async function getWarehousesCached(
  id: ShippingProviderId,
  cityRef: string,
  query?: string,
  kind: WarehouseKind = 'branch',
): Promise<ShippingWarehouse[]> {
  if (!providers[id].isConfigured() || !cityRef) return []
  // `wh3` (walk 19a): points carry the parcel-locker flag; `wh2` rows don't.
  const key = `${id}:wh3:${cityRef}`
  let pending = inflight.get(key)
  if (!pending) {
    pending = loadWarehouses(id, cityRef, key).finally(() => inflight.delete(key))
    inflight.set(key, pending)
  }
  const ofKind = warehousesOfKind(await pending, kind)
  return query ? ofKind.filter((w) => warehouseMatches(w, query)) : ofKind
}

export type { ShippingCity, ShippingWarehouse } from './types'
