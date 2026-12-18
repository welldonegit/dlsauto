'use client'

import type { ProductCardData } from '@/components/ProductCard'

/**
 * GA4 recommended events pushed to `window.dataLayer` for GTM (DEV_CONTEXT §2,
 * §8; polish 2). GTM, GA4 and the Meta pixel live only inside the container
 * (settings.gtmId); the site only pushes. Rules (GA4 ecommerce, client_type=gtm):
 * - ecommerce data sits in an `ecommerce` object, and every ecommerce push is
 *   preceded by `{ ecommerce: null }` so the previous object does not leak;
 * - `item_id` is the article (SKU) everywhere, `item_category` the category name;
 * - currency UAH whenever a value is sent.
 * No-ops on the server, so it is safe to call from any client component.
 */

type DataLayerEvent = Record<string, unknown>

declare global {
  interface Window {
    dataLayer?: DataLayerEvent[]
  }
}

function push(event: DataLayerEvent): void {
  if (typeof window === 'undefined') return
  window.dataLayer = window.dataLayer ?? []
  window.dataLayer.push(event)
}

const CURRENCY = 'UAH'

/** One GA4 ecommerce event: clear the previous object, then push the new one. */
function pushEcommerce(event: string, ecommerce: Record<string, unknown>): void {
  push({ ecommerce: null })
  push({ event, ecommerce })
}

/** A line of an ecommerce event (card, cart or order). */
export type AnalyticsItem = {
  /** Article — GA4 `item_id`. */
  sku: string
  name: string
  price: number
  qty?: number
  /** Category name — GA4 `item_category`. */
  category?: string | null
  /** Donor/model label — GA4 `item_variant`. */
  model?: string | null
}

/** GA4 `items[]` entry. */
export function toGa4Item(it: AnalyticsItem, index?: number): Record<string, unknown> {
  return {
    item_id: it.sku,
    item_name: it.name,
    price: it.price,
    quantity: it.qty ?? 1,
    ...(it.category ? { item_category: it.category } : {}),
    ...(it.model ? { item_variant: it.model } : {}),
    ...(index !== undefined ? { index } : {}),
  }
}

const fromCard = (p: ProductCardData): AnalyticsItem => ({
  sku: p.sku,
  name: p.name,
  price: p.price,
  category: p.category,
  model: p.model,
})

const valueOf = (items: AnalyticsItem[]) => items.reduce((s, it) => s + it.price * (it.qty ?? 1), 0)

/** currency + value + items — the body of most ecommerce events. */
const priced = (items: AnalyticsItem[]) => ({
  currency: CURRENCY,
  value: valueOf(items),
  items: items.map((it) => toGa4Item(it)),
})

// ------------------------------------------------------------------ listings
/** A product rail/list came into view. */
export function trackViewItemList(
  listId: string,
  listName: string,
  items: ProductCardData[],
): void {
  pushEcommerce('view_item_list', {
    item_list_id: listId,
    item_list_name: listName,
    items: items.map((p, i) => toGa4Item(fromCard(p), i)),
  })
}

/** A product card was clicked through to its page. */
export function trackSelectItem(listId: string, listName: string, item: ProductCardData): void {
  pushEcommerce('select_item', {
    item_list_id: listId,
    item_list_name: listName,
    items: [toGa4Item(fromCard(item))],
  })
}

/** A product was added to the wishlist (heart). */
export function trackAddToWishlist(item: ProductCardData): void {
  pushEcommerce('add_to_wishlist', priced([fromCard(item)]))
}

/** A product page was viewed. */
export function trackViewItem(item: ProductCardData): void {
  pushEcommerce('view_item', priced([fromCard(item)]))
}

/** A product suggestion from the header autocomplete was chosen — GA4 `select_item`. */
export function trackSelectSuggestion(item: { sku: string; name: string; price?: number }): void {
  pushEcommerce('select_item', {
    item_list_id: 'search_suggest',
    item_list_name: 'Підказки пошуку',
    items: [
      {
        item_id: item.sku,
        item_name: item.name,
        ...(item.price ? { price: item.price } : {}),
        quantity: 1,
      },
    ],
  })
}

// -------------------------------------------------------------------- search
/** A search was issued (header field, suggestions, «Часто шукають») — GA4 `search`. */
export function trackSearch(searchTerm: string): void {
  push({ event: 'search', search_term: searchTerm })
}

/** The /search results page rendered — query + number of results. */
export function trackViewSearchResults(searchTerm: string, resultsCount: number): void {
  push({ event: 'view_search_results', search_term: searchTerm, results_count: resultsCount })
}

// --------------------------------------------------------- cart / checkout
/** Cart/order line for ecommerce events (kept as a name for the call sites). */
export type CartEventItem = AnalyticsItem

export function trackAddToCart(item: CartEventItem): void {
  pushEcommerce('add_to_cart', priced([item]))
}
export function trackRemoveFromCart(item: CartEventItem): void {
  pushEcommerce('remove_from_cart', priced([item]))
}
export function trackViewCart(items: CartEventItem[]): void {
  pushEcommerce('view_cart', priced(items))
}
export function trackBeginCheckout(items: CartEventItem[]): void {
  pushEcommerce('begin_checkout', priced(items))
}
export function trackAddShippingInfo(items: CartEventItem[], shipping_tier: string): void {
  pushEcommerce('add_shipping_info', { ...priced(items), shipping_tier })
}
export function trackAddPaymentInfo(items: CartEventItem[], payment_type: string): void {
  pushEcommerce('add_payment_info', { ...priced(items), payment_type })
}

/**
 * The order was placed (checkout, right after `placeOrder` succeeds and before
 * the redirect — so reloading /order/<number> never repeats it; GA4 also
 * de-duplicates purchases by `transaction_id`). Value = the parts; delivery is
 * paid to the carrier.
 */
export function trackPurchase(orderNumber: string, items: CartEventItem[]): void {
  pushEcommerce('purchase', { transaction_id: orderNumber, ...priced(items), shipping: 0 })
}

// --------------------------------------------------------------------- leads
/**
 * Lead forms counted as GA4 `generate_lead` (owner 18.12): every client request;
 * a vacancy reply is not a customer lead. `lead_source` = the form.
 */
export const LEAD_EVENT_FORMS = [
  'footer',
  'header',
  'contacts',
  'search',
  'sto',
  'fuel',
  'buyout',
  'car-order',
] as const
export type LeadEventForm = (typeof LEAD_EVENT_FORMS)[number]

export function isLeadEventForm(form: string): form is LeadEventForm {
  return (LEAD_EVENT_FORMS as readonly string[]).includes(form)
}

/** A lead form was accepted by the server (not a bot trap or a repeat). */
export function trackGenerateLead(form: string): void {
  if (!isLeadEventForm(form)) return
  push({ event: 'generate_lead', lead_source: form })
}
