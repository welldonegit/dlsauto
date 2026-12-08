/**
 * Shared shipping-carrier shapes (Nova Poshta / Delivery). Types only — both
 * providers implement {@link ShippingProvider}; the registry + DB cache in
 * ./index.ts ties them together for the checkout autocomplete. Imports only the
 * (cycle-free) FetchLike type — providers import these types, the registry
 * imports both providers.
 */
import type { FetchLike } from '@/integrations/http'

export type ShippingCity = {
  /** Carrier city id used to fetch warehouses. */
  ref: string
  name: string
  /** Region ("Дніпропетровська обл."), for disambiguation. */
  area?: string
}

export type ShippingWarehouse = {
  ref: string
  /** Full description ("Відділення №1, вул. Центральна, 12"). */
  name: string
  number?: string
  /** Nova Poshta parcel locker (`CategoryOfWarehouse: "Postomat"`), walk 19a. */
  postomat?: boolean
}

/**
 * Which points a branch field lists (owner 08.12, walk 19a): «на відділення» —
 * everything but parcel lockers (large parts don't fit), «на поштомат» — lockers
 * only. Delivery has no lockers: `branch` there is the whole list.
 */
export type WarehouseKind = 'branch' | 'postomat'

export type ProviderCallOpts = {
  /** Injected fetch (tests). */
  fetchImpl?: FetchLike
  /** Override the env API key (tests). */
  apiKey?: string
  limit?: number
}

export interface ShippingProvider {
  readonly id: 'np' | 'delivery'
  /** True when the API key is present → live autocomplete; false → plain text input. */
  isConfigured(opts?: Pick<ProviderCallOpts, 'apiKey'>): boolean
  searchCities(query: string, opts?: ProviderCallOpts): Promise<ShippingCity[]>
  getWarehouses(
    cityRef: string,
    query?: string,
    opts?: ProviderCallOpts,
  ): Promise<ShippingWarehouse[]>
}
