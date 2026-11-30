'use client'

import type { ProductCardData } from '@/components/ProductCard'

/**
 * GA4-style ecommerce events pushed to `window.dataLayer` (DEV_CONTEXT §8). We
 * only emit the events — GTM / GA itself is wired in a later stage. No-ops on
 * the server and when nothing consumes the layer, so it is safe to call from any
 * client component.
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

/** One product → a GA4 `items[]` entry. */
function toItem(p: ProductCardData, index?: number) {
  return {
    item_id: p.id,
    item_name: p.name,
    price: p.price,
    ...(p.model ? { item_variant: p.model } : {}),
    ...(index !== undefined ? { index } : {}),
  }
}

/** A product rail/list came into view. */
export function trackViewItemList(
  listId: string,
  listName: string,
  items: ProductCardData[],
): void {
  push({
    event: 'view_item_list',
    item_list_id: listId,
    item_list_name: listName,
    items: items.map((p, i) => toItem(p, i)),
  })
}

/** A product card was clicked through to its page. */
export function trackSelectItem(listId: string, listName: string, item: ProductCardData): void {
  push({
    event: 'select_item',
    item_list_id: listId,
    item_list_name: listName,
    items: [toItem(item)],
  })
}

/** A product was added to the wishlist (heart). */
export function trackAddToWishlist(item: ProductCardData): void {
  push({ event: 'add_to_wishlist', items: [toItem(item)] })
}

/** A product page was viewed (DEV_CONTEXT §8 dataLayer). */
export function trackViewItem(item: ProductCardData): void {
  push({ event: 'view_item', items: [toItem(item)] })
}

/** A product was added to the comparison set. */
export function trackAddToCompare(item: ProductCardData): void {
  push({ event: 'add_to_compare', items: [toItem(item)] })
}

/** A search was issued (header field, suggestions, «Часто шукають») — GA4 `search`. */
export function trackSearch(searchTerm: string): void {
  push({ event: 'search', search_term: searchTerm })
}

/** The /search results page rendered — query + number of results (DEV_CONTEXT §8). */
export function trackViewSearchResults(searchTerm: string, resultsCount: number): void {
  push({ event: 'view_search_results', search_term: searchTerm, results_count: resultsCount })
}

/** A suggestion from the header autocomplete was chosen — GA4 `select_item`. */
export function trackSelectSuggestion(item: { id: string; name: string; price?: number }): void {
  push({
    event: 'select_item',
    item_list_id: 'search_suggest',
    item_list_name: 'Підказки пошуку',
    items: [
      { item_id: item.id, item_name: item.name, ...(item.price ? { price: item.price } : {}) },
    ],
  })
}

// --------------------------------------------------------- cart / checkout (§8)
/** Minimal cart/order line for ecommerce events. */
export type CartEventItem = { sku: string; name: string; price: number; qty?: number }
const toCartItem = (it: CartEventItem) => ({
  item_id: it.sku,
  item_name: it.name,
  price: it.price,
  quantity: it.qty ?? 1,
})
const value = (items: CartEventItem[]) => items.reduce((s, it) => s + it.price * (it.qty ?? 1), 0)
const CURRENCY = 'UAH'

export function trackAddToCart(item: CartEventItem): void {
  push({
    event: 'add_to_cart',
    currency: CURRENCY,
    value: value([item]),
    items: [toCartItem(item)],
  })
}
export function trackRemoveFromCart(item: CartEventItem): void {
  push({
    event: 'remove_from_cart',
    currency: CURRENCY,
    value: value([item]),
    items: [toCartItem(item)],
  })
}
export function trackViewCart(items: CartEventItem[]): void {
  push({
    event: 'view_cart',
    currency: CURRENCY,
    value: value(items),
    items: items.map(toCartItem),
  })
}
export function trackBeginCheckout(items: CartEventItem[]): void {
  push({
    event: 'begin_checkout',
    currency: CURRENCY,
    value: value(items),
    items: items.map(toCartItem),
  })
}
export function trackAddShippingInfo(items: CartEventItem[], shipping_tier: string): void {
  push({
    event: 'add_shipping_info',
    currency: CURRENCY,
    value: value(items),
    shipping_tier,
    items: items.map(toCartItem),
  })
}
export function trackAddPaymentInfo(items: CartEventItem[], payment_type: string): void {
  push({
    event: 'add_payment_info',
    currency: CURRENCY,
    value: value(items),
    payment_type,
    items: items.map(toCartItem),
  })
}
export function trackPurchase(
  orderNumber: string,
  items: CartEventItem[],
  opts?: { shipping?: number },
): void {
  push({
    event: 'purchase',
    ecommerce: {
      transaction_id: orderNumber,
      currency: CURRENCY,
      value: value(items),
      shipping: opts?.shipping ?? 0,
      items: items.map(toCartItem),
    },
  })
}
