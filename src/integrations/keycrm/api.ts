/**
 * Typed KeyCRM endpoints used by the site (OpenAPI v1.2.0 —
 * docs/integrations/keycrm/api.yaml; KEYCRM_PLAN §2). Shapes are trimmed to the
 * fields we read. All calls go through {@link KeycrmClient} (limiter, retries).
 */
import type { CallOptions, KeycrmClient } from './client'
import { KeycrmError } from './client'

export type Paginated<T> = {
  total: number
  current_page: number
  per_page: number
  data: T[]
  next_page_url?: string | null
}

/** `GET /offers/stocks` row. Available = quantity − reserve. */
export type OfferStock = { id: number; sku: string | null; quantity: number; reserve: number }

/** `GET /offers` row (with `include=product`). */
export type Offer = {
  id: number
  product_id: number
  sku: string | null
  quantity?: number
  in_reserve?: number
  product?: { id: number; name?: string; sku?: string | null }
}

/** Order as returned by `POST /order` / `GET /order` (fields we use). */
export type KeycrmOrder = {
  id: number
  source_uuid: string | null
  source_id: number
  status_id: number
  status_group_id?: number
  payment_status?: 'not_paid' | 'part_paid' | 'paid' | 'overpaid'
}

export type OrderPayment = {
  payment_method_id: number
  amount: number
  status: 'paid' | 'not_paid' | 'canceled'
  description?: string
}

export type OrderProduct = {
  sku: string
  price: number
  quantity: number
  name?: string
  picture?: string
}

/** `POST /order` body (KEYCRM_PLAN §2.1). Only `source_id` + `buyer` are required. */
export type CreateOrderBody = {
  source_id: number
  source_uuid: string
  ordered_at?: string
  buyer: { full_name?: string; phone?: string; email?: string }
  products: OrderProduct[]
  payments?: OrderPayment[]
  shipping?: {
    delivery_service_id?: number
    warehouse_ref?: string
    shipping_service?: string
    shipping_address_city?: string
    shipping_receive_point?: string
  }
  marketing?: Partial<
    Record<'utm_source' | 'utm_medium' | 'utm_campaign' | 'utm_term' | 'utm_content', string>
  >
  buyer_comment?: string
  manager_comment?: string
}

export type ImportProduct = {
  name: string
  sku: string
  price: number
  currency_code?: string
  description?: string
  pictures?: string[]
}

/** KeyCRM page size cap. */
export const PAGE_LIMIT = 50

export function createOrder(c: KeycrmClient, body: CreateOrderBody): Promise<KeycrmOrder> {
  return c.post<KeycrmOrder>('/order', body)
}

/** True for KeyCRM's duplicate-`source_uuid` validation error (KEYCRM_PLAN §2.1). */
export function isSourceUuidTaken(err: unknown): boolean {
  if (!(err instanceof KeycrmError) || err.status !== 422) return false
  const text = `${err.message} ${JSON.stringify(err.body ?? '')}`.toLowerCase()
  return text.includes('source uuid has already been taken') || text.includes('source_uuid')
}

export async function findOrderBySourceUuid(
  c: KeycrmClient,
  sourceUuid: string,
  sourceId: number,
): Promise<KeycrmOrder | null> {
  const res = await c.get<Paginated<KeycrmOrder>>('/order', {
    limit: 1,
    filter: { source_uuid: sourceUuid, source_id: sourceId },
  })
  return res?.data?.find((o) => o.source_uuid === sourceUuid) ?? null
}

/** One page of stocks; `skus` (≤ 50) narrows to those offers. */
export function getStocks(
  c: KeycrmClient,
  q: { page?: number; skus?: string[] } = {},
  co?: CallOptions,
): Promise<Paginated<OfferStock>> {
  return c.get<Paginated<OfferStock>>(
    '/offers/stocks',
    {
      limit: PAGE_LIMIT,
      page: q.page ?? 1,
      ...(q.skus?.length ? { filter: { offers_sku: q.skus.join(',') } } : {}),
    },
    co,
  )
}

/** One page of offers with their product (`include=product`); `skus` (≤ 50) narrows. */
export function getOffers(
  c: KeycrmClient,
  q: { page?: number; skus?: string[] } = {},
): Promise<Paginated<Offer>> {
  return c.get<Paginated<Offer>>('/offers', {
    limit: PAGE_LIMIT,
    page: q.page ?? 1,
    include: 'product',
    ...(q.skus?.length ? { filter: { sku: q.skus.join(',') } } : {}),
  })
}

/** Bulk-create products (≤ 100). KeyCRM answers `{ status }` only — ids come from {@link getOffers}. */
export function importProducts(c: KeycrmClient, products: ImportProduct[]): Promise<unknown> {
  if (products.length > 100) throw new KeycrmError('importProducts: at most 100 per call')
  return c.post('/products/import', { products })
}

/** Set stock TO the value (a stock document in KeyCRM), ≤ 10 000 rows; 202. */
export function setStocks(
  c: KeycrmClient,
  warehouseId: number,
  stocks: { sku: string; quantity: number }[],
): Promise<unknown> {
  return c.put('/offers/stocks', { warehouse_id: warehouseId, stocks })
}

/** Split into chunks (50 skus per filtered GET, 100 per import). */
export function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}
