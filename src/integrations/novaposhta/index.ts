/**
 * Nova Poshta integration (DEV_CONTEXT §6, prompt §Б). City + warehouse
 * autocomplete for the checkout. All calls go through the v2 JSON API
 * (`https://api.novaposhta.ua/v2.0/json/`) via the shared HTTP helper (timeout +
 * retries + logging). The public reference methods (`Address.getCities`,
 * `AddressGeneral.getWarehouses`) answer with an **empty** apiKey (verified live
 * 2026-12-01), so `isConfigured()` is always true — the checkout autocomplete
 * works without a key. `NOVAPOSHTA_API_KEY` is optional: if set it is still sent
 * (harmless, and needed only for non-reference methods such as creating waybills,
 * out of scope here). Server-side only — the key never reaches the browser.
 * Dictionaries are cached in the DB by the registry (../shipping), refreshed
 * nightly by the worker.
 */
import { type FetchLike, IntegrationError, requestJson } from '@/integrations/http'
import { MIN_CITY_QUERY } from '@/integrations/shipping/normalize'
import type {
  ProviderCallOpts,
  ShippingCity,
  ShippingProvider,
  ShippingWarehouse,
} from '@/integrations/shipping/types'

const API_URL = 'https://api.novaposhta.ua/v2.0/json/'
/** getWarehouses page size (~0.75 s, ~1.5 MB raw per page, measured 08.12). */
const WAREHOUSE_PAGE = 500
/** Safety stop: 40 × 500 = 20 000 points, far above any city. */
const WAREHOUSE_MAX_PAGES = 40

type NpResponse<T> = {
  success: boolean
  data: T[]
  errors: string[]
  warnings: unknown[]
  info: unknown
}

export type NpCity = {
  Ref: string
  Description: string
  AreaDescription?: string
  /** Settlement type, uk: «місто» / «село» / «селище міського типу» (live 08.12). */
  SettlementTypeDescription?: string
}

/**
 * Order of the city list (owner 08.12, walk 19): settlements of type «місто»
 * first, then the rest; alphabetical inside each group. «дні» → Дніпро first,
 * Дніпрельстан (село) after the cities. Pure.
 */
export function orderNpCities<T extends NpCity>(cities: readonly T[]): T[] {
  const isCity = (c: NpCity) => c.SettlementTypeDescription?.trim().toLowerCase() === 'місто'
  return [...cities].sort(
    (a, b) =>
      Number(isCity(b)) - Number(isCity(a)) || a.Description.localeCompare(b.Description, 'uk'),
  )
}
export type NpWarehouse = {
  Ref: string
  Description: string
  Number?: string
  /** «Branch» / «DropOff» (пункт) / «Postomat» … (live, Запоріжжя 08.12). */
  CategoryOfWarehouse?: string
}

/** Pure: NP point → shared shape, parcel lockers flagged (walk 19a). */
export function mapNpWarehouse(w: NpWarehouse): ShippingWarehouse {
  return {
    ref: w.Ref,
    name: w.Description,
    number: w.Number,
    ...(w.CategoryOfWarehouse === 'Postomat' ? { postomat: true } : {}),
  }
}

function apiKey(opts?: Pick<ProviderCallOpts, 'apiKey'>): string {
  return opts?.apiKey ?? process.env.NOVAPOSHTA_API_KEY ?? ''
}

async function call<T>(
  key: string,
  modelName: string,
  calledMethod: string,
  methodProperties: Record<string, string>,
  fetchImpl?: FetchLike,
): Promise<T[]> {
  const res = await requestJson<NpResponse<T>>('novaposhta', API_URL, {
    method: 'POST',
    body: { apiKey: key, modelName, calledMethod, methodProperties },
    fetchImpl,
  })
  // A refusal (rate limit, key trouble) is an error, not "nothing found": the
  // registry then serves the stale cache instead of storing an empty list.
  if (!res.success) {
    throw new IntegrationError(`novaposhta ${calledMethod}: ${(res.errors ?? []).join('; ')}`)
  }
  return res.data ?? []
}

export const novaposhta: ShippingProvider = {
  id: 'np',

  isConfigured() {
    // Reference dictionaries are public (empty apiKey works), so the carrier is
    // always usable for the checkout autocomplete.
    return true
  },

  async searchCities(query, opts) {
    const key = apiKey(opts)
    if (query.trim().length < MIN_CITY_QUERY) return []
    // getCities matches the start of the Ukrainian and the Russian name
    // («днепр» → Дніпро, «киев» → Київ), checked live 08.12.
    const data = await call<NpCity>(
      key,
      'Address',
      'getCities',
      { FindByString: query.trim(), Limit: String(opts?.limit ?? 30) },
      opts?.fetchImpl,
    )
    return orderNpCities(data).map((c): ShippingCity => ({
      ref: c.Ref,
      name: c.Description,
      area: c.AreaDescription,
    }))
  },

  async getWarehouses(cityRef, query, opts) {
    const key = apiKey(opts)
    if (!cityRef) return []
    // No ceiling (owner 08.12): Київ has ~8 100 points. A request without Limit
    // is refused (403), so read pages until a short one.
    const size = opts?.limit ?? WAREHOUSE_PAGE
    const out: ShippingWarehouse[] = []
    for (let page = 1; page <= WAREHOUSE_MAX_PAGES; page++) {
      const props: Record<string, string> = {
        CityRef: cityRef,
        Limit: String(size),
        Page: String(page),
      }
      if (query && query.trim()) props.FindByString = query.trim()
      const data = await call<NpWarehouse>(
        key,
        'AddressGeneral',
        'getWarehouses',
        props,
        opts?.fetchImpl,
      )
      for (const w of data) out.push(mapNpWarehouse(w))
      if (data.length < size) break
    }
    return out
  },
}

export default novaposhta
