/**
 * Delivery (delivery-auto.com) integration (DEV_CONTEXT §6, prompt §Б). Same
 * contract as Nova Poshta: city + warehouse autocomplete for the checkout,
 * through the shared HTTP helper.
 *
 * Public catalog API v4 (doc `API_Delivery_v3_5_3.pdf`, base
 * `https://www.delivery-auto.com/api/v4`). The `/Public/*` methods need **no
 * key** (verified live 2026-12-01), so `isConfigured()` is always true and the
 * checkout autocomplete works without `DELIVERY_API_KEY`. In Delivery's model an
 * "area" is a settlement/city: cities come from `GetAreasList` (filtered by name,
 * country 1 = Ukraine, warehouse-bearing cities only — no `fl_all`), warehouses
 * from `GetWarehousesList` by `CityId`. Envelope is `{ status, data }`.
 * Server-side only. The raw field names are mapped to the shared
 * ShippingCity/Warehouse shape; if the live payload differs, only this file
 * changes — callers depend on the shared shape.
 */
import { IntegrationError, requestJson } from '@/integrations/http'
import {
  cityNameStartsWith,
  MIN_CITY_QUERY,
  warehouseMatches,
} from '@/integrations/shipping/normalize'
import type {
  ShippingCity,
  ShippingProvider,
  ShippingWarehouse,
} from '@/integrations/shipping/types'

const BASE_URL = 'https://www.delivery-auto.com/api/v4'
const CULTURE = 'uk-UA'
const CULTURE_RU = 'ru-RU'
const COUNTRY = '1' // Ukraine

type DeliveryEnvelope<T> = { status?: boolean; data?: T[] }
type DeliveryArea = { id: string; name: string }
type DeliveryWarehouse = { id: string; name?: string; address?: string; Number?: string }

export const delivery: ShippingProvider = {
  id: 'delivery',

  isConfigured() {
    // Public catalog API requires no key → always usable for autocomplete.
    return true
  },

  async searchCities(query, opts) {
    if (query.trim().length < MIN_CITY_QUERY) return []
    // `cityName` matches anywhere in the Ukrainian name only («днепр» → nothing).
    // The whole list is ~250 warehouse cities, so take it in both cultures
    // (same ids) and match the start of either name (owner 08.12).
    const list = (culture: string) =>
      requestJson<DeliveryEnvelope<DeliveryArea>>(
        'delivery',
        `${BASE_URL}/Public/GetAreasList?culture=${culture}&country=${COUNTRY}`,
        { fetchImpl: opts?.fetchImpl },
      )
    const [uk, ru] = await Promise.all([list(CULTURE), list(CULTURE_RU)])
    if (uk.status === false || ru.status === false) {
      throw new IntegrationError('delivery GetAreasList: status false')
    }
    const ruName = new Map((ru.data ?? []).map((c) => [String(c.id ?? ''), c.name ?? '']))
    return (uk.data ?? [])
      .map((c): ShippingCity => ({ ref: String(c.id ?? ''), name: c.name ?? '' }))
      .filter(
        (c) =>
          c.ref &&
          c.name &&
          (cityNameStartsWith(c.name, query) || cityNameStartsWith(ruName.get(c.ref) ?? '', query)),
      )
      .slice(0, opts?.limit ?? 30)
  },

  async getWarehouses(cityRef, query, opts) {
    if (!cityRef) return []
    const url =
      `${BASE_URL}/Public/GetWarehousesList?culture=${CULTURE}&country=${COUNTRY}` +
      `&CityId=${encodeURIComponent(cityRef)}`
    const res = await requestJson<DeliveryEnvelope<DeliveryWarehouse>>('delivery', url, {
      fetchImpl: opts?.fetchImpl,
    })
    return (res.data ?? [])
      .map((w): ShippingWarehouse => {
        const base = w.name ?? ''
        const name = w.address && base ? `${base}, ${w.address}` : base || (w.address ?? '')
        return { ref: String(w.id ?? ''), name, number: w.Number }
      })
      .filter((w) => w.ref && w.name && (!query || warehouseMatches(w, query)))
      .slice(0, opts?.limit ?? Infinity)
  },
}

export default delivery
