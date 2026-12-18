/**
 * Скидка «Стара ціна» (DEV_CONTEXT §5, polish 2, owner 18.12 Г1–Г3). The product
 * stores the old (full) price next to the current one; «−N%» is derived from
 * the two. Pure — used by the Products hooks, the storefront, feeds and jsonld.
 *
 * - On sale = a whole old price strictly above a positive current price.
 * - `oldPrice ≤ price` (e.g. KeyCRM raised the price): no discount anywhere,
 *   the value is kept — the price may come back (Г2).
 * - The admin error fires only when this very save changes `oldPrice`: price
 *   writes from KeyCRM, `prom:sync`, imports and saves of other fields never
 *   fail because of a stored old price.
 */

export const OLD_PRICE_NOT_ABOVE = 'Стара ціна має бути більшою за ціну.'
export const OLD_PRICE_NOT_WHOLE = 'Стара ціна — ціле число гривень.'

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

const rawPercent = (p: number | null, o: number | null): number =>
  p != null && o != null && p > 0 && o > p ? Math.round(((o - p) / o) * 100) : 0

/**
 * The one sale predicate — `onSale` hook, storefront, «Акції», feeds, jsonld:
 * the old price is above a positive price **and** «−N%» rounds to ≥ 1
 * (7000 / 6990 → 0 % → no discount, never «−0%»).
 */
export function isOnSale(price: unknown, oldPrice: unknown): boolean {
  return rawPercent(num(price), num(oldPrice)) >= 1
}

export const OLD_PRICE_HINT =
  'Знижка не показується: стара ціна має бути щонайменше на 1% більшою за поточну'

/** Admin hint under «Стара ціна»: an old price is set but shows no discount (same rule). */
export function showOldPriceHint(price: unknown, oldPrice: unknown): boolean {
  return num(oldPrice) != null && !isOnSale(price, oldPrice)
}

/** «−N%» = round((old − price) / old × 100); 0 when not on sale. */
export function discountPercent(price: unknown, oldPrice: unknown): number {
  return rawPercent(num(price), num(oldPrice))
}

/**
 * Field validator of `products.oldPrice`. `previousValue` is the stored value
 * (server) or the form's initial value (admin form state); an unchanged value
 * always passes, whatever the current price.
 */
export function validateOldPrice(
  value: unknown,
  opts: { previousValue?: unknown; siblingData?: { price?: unknown } },
): true | string {
  if (value == null || value === '') return true
  if (value === opts.previousValue) return true
  const o = num(value)
  if (o == null || !Number.isInteger(o)) return OLD_PRICE_NOT_WHOLE
  const p = num(opts.siblingData?.price)
  if (p != null && o <= p) return OLD_PRICE_NOT_ABOVE
  return true
}

/**
 * `onSale` for a write: incoming values win, the stored doc fills the rest
 * (a price-only `payload.update` carries no `oldPrice`).
 */
export function onSaleForWrite(
  data: { price?: unknown; oldPrice?: unknown },
  originalDoc?: { price?: unknown; oldPrice?: unknown } | null,
): boolean {
  const price = 'price' in data ? data.price : originalDoc?.price
  const oldPrice = 'oldPrice' in data ? data.oldPrice : originalDoc?.oldPrice
  return isOnSale(price, oldPrice)
}
