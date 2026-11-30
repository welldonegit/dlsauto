/**
 * Delivery (delivery-auto.com) integration (DEV_CONTEXT §6, prompt §Б). Same
 * contract as Nova Poshta: city + warehouse autocomplete for the checkout,
 * through the shared HTTP helper. Key from env (`DELIVERY_API_KEY`); no key →
 * `isConfigured()` false → plain text fallback. Server-side only.
 *
 * Delivery's public catalog API (`/api/v4/Public/...`) returns localized name
 * lists; the exact field names below mirror its documented shape and are
 * covered by mock tests. If the live payload differs, only this mapping changes
 * — callers depend on the shared ShippingCity/Warehouse shape, not the raw API.
 */
import { requestJson } from '@/integrations/http'
import type {
  ProviderCallOpts,
  ShippingCity,
  ShippingProvider,
  ShippingWarehouse,
} from '@/integrations/shipping/types'

const BASE_URL = 'https://www.delivery-auto.com/api/v4'

type DeliveryEnvelope<T> = { status?: boolean; data?: T[] }
type DeliveryCity = { id?: string; Id?: string; name?: string; Name?: string; area?: string }
type DeliveryWarehouse = {
  id?: string
  Id?: string
  name?: string
  Name?: string
  address?: string
  number?: string
}

function apiKey(opts?: Pick<ProviderCallOpts, 'apiKey'>): string {
  return opts?.apiKey ?? process.env.DELIVERY_API_KEY ?? ''
}

function authHeaders(key: string): Record<string, string> {
  return key ? { Authorization: `Bearer ${key}` } : {}
}

export const delivery: ShippingProvider = {
  id: 'delivery',

  isConfigured(opts) {
    return apiKey(opts).length > 0
  },

  async searchCities(query, opts) {
    const key = apiKey(opts)
    if (!key || query.trim().length < 2) return []
    const url = `${BASE_URL}/Public/GetCitiesList?culture=uk&cityName=${encodeURIComponent(query.trim())}`
    const res = await requestJson<DeliveryEnvelope<DeliveryCity>>('delivery', url, {
      headers: authHeaders(key),
      fetchImpl: opts?.fetchImpl,
    })
    return (res.data ?? [])
      .map((c): ShippingCity => ({
        ref: String(c.id ?? c.Id ?? ''),
        name: c.name ?? c.Name ?? '',
        area: c.area,
      }))
      .filter((c) => c.ref && c.name)
      .slice(0, opts?.limit ?? 10)
  },

  async getWarehouses(cityRef, query, opts) {
    const key = apiKey(opts)
    if (!key || !cityRef) return []
    const url = `${BASE_URL}/Public/GetWarehousesList?culture=uk&cityId=${encodeURIComponent(cityRef)}`
    const res = await requestJson<DeliveryEnvelope<DeliveryWarehouse>>('delivery', url, {
      headers: authHeaders(key),
      fetchImpl: opts?.fetchImpl,
    })
    const q = query?.trim().toLowerCase()
    return (res.data ?? [])
      .map((w): ShippingWarehouse => ({
        ref: String(w.id ?? w.Id ?? ''),
        name: w.name ?? w.Name ?? w.address ?? '',
        number: w.number,
      }))
      .filter((w) => w.ref && w.name && (!q || w.name.toLowerCase().includes(q)))
      .slice(0, opts?.limit ?? 50)
  },
}

export default delivery
