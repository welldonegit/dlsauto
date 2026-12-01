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
import { requestJson } from '@/integrations/http'
import type {
  ShippingCity,
  ShippingProvider,
  ShippingWarehouse,
} from '@/integrations/shipping/types'

const BASE_URL = 'https://www.delivery-auto.com/api/v4'
const CULTURE = 'uk-UA'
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
    if (query.trim().length < 2) return []
    const url =
      `${BASE_URL}/Public/GetAreasList?culture=${CULTURE}&country=${COUNTRY}` +
      `&cityName=${encodeURIComponent(query.trim())}`
    const res = await requestJson<DeliveryEnvelope<DeliveryArea>>('delivery', url, {
      fetchImpl: opts?.fetchImpl,
    })
    return (res.data ?? [])
      .map((c): ShippingCity => ({ ref: String(c.id ?? ''), name: c.name ?? '' }))
      .filter((c) => c.ref && c.name)
      .slice(0, opts?.limit ?? 10)
  },

  async getWarehouses(cityRef, query, opts) {
    if (!cityRef) return []
    const url =
      `${BASE_URL}/Public/GetWarehousesList?culture=${CULTURE}&country=${COUNTRY}` +
      `&CityId=${encodeURIComponent(cityRef)}`
    const res = await requestJson<DeliveryEnvelope<DeliveryWarehouse>>('delivery', url, {
      fetchImpl: opts?.fetchImpl,
    })
    const q = query?.trim().toLowerCase()
    return (res.data ?? [])
      .map((w): ShippingWarehouse => {
        const base = w.name ?? ''
        const name = w.address && base ? `${base}, ${w.address}` : base || (w.address ?? '')
        return { ref: String(w.id ?? ''), name, number: w.Number }
      })
      .filter((w) => w.ref && w.name && (!q || w.name.toLowerCase().includes(q)))
      .slice(0, opts?.limit ?? 50)
  },
}

export default delivery
