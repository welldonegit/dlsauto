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
import { type FetchLike, requestJson } from '@/integrations/http'
import type {
  ProviderCallOpts,
  ShippingCity,
  ShippingProvider,
  ShippingWarehouse,
} from '@/integrations/shipping/types'

const API_URL = 'https://api.novaposhta.ua/v2.0/json/'

type NpResponse<T> = {
  success: boolean
  data: T[]
  errors: string[]
  warnings: unknown[]
  info: unknown
}

type NpCity = { Ref: string; Description: string; AreaDescription?: string }
type NpWarehouse = { Ref: string; Description: string; Number?: string }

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
  if (!res.success) return []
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
    if (query.trim().length < 2) return []
    const data = await call<NpCity>(
      key,
      'Address',
      'getCities',
      { FindByString: query.trim(), Limit: String(opts?.limit ?? 10) },
      opts?.fetchImpl,
    )
    return data.map((c): ShippingCity => ({
      ref: c.Ref,
      name: c.Description,
      area: c.AreaDescription,
    }))
  },

  async getWarehouses(cityRef, query, opts) {
    const key = apiKey(opts)
    if (!cityRef) return []
    const props: Record<string, string> = { CityRef: cityRef, Limit: String(opts?.limit ?? 50) }
    if (query && query.trim()) props.FindByString = query.trim()
    const data = await call<NpWarehouse>(
      key,
      'AddressGeneral',
      'getWarehouses',
      props,
      opts?.fetchImpl,
    )
    return data.map((w): ShippingWarehouse => ({
      ref: w.Ref,
      name: w.Description,
      number: w.Number,
    }))
  },
}

export default novaposhta
