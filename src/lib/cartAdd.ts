'use client'

import type { ProductCardData } from '@/components/ProductCard'
import { showToast } from '@/components/ui/ToastHost'
import { isLocale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { trackAddToCart } from '@/lib/analytics'
import { cartAdd } from '@/lib/cart'

/**
 * Add a product card to the cart from anywhere (ProductCard, QuickView, product
 * page buy actions). Builds the cart line from the card data, fires the
 * localized "Додано в кошик" toast and the `add_to_cart` dataLayer event. Already
 * in the cart → re-shows the toast without duplicating the line (parts are
 * single units). Locale is read from `<html lang>` so the text matches the page
 * without threading the dictionary through every card. `maxQty` starts at 1 and
 * is refined by the server re-check when the cart drawer opens.
 */
export function addProductToCart(data: ProductCardData): void {
  const lang = typeof document !== 'undefined' ? document.documentElement.lang : 'uk'
  const dict = getDictionary(isLocale(lang) ? lang : 'uk')
  cartAdd({
    sku: data.sku,
    name: data.name,
    donor: data.model,
    category: data.category ?? null,
    oem: data.oem,
    price: data.price,
    photo: data.photos[0] || null,
    city: data.city,
    maxQty: 1,
  })
  trackAddToCart({
    sku: data.sku,
    name: data.name,
    price: data.price,
    qty: 1,
    category: data.category,
    model: data.model,
  })
  showToast({ title: dict.cart.added, description: data.name, status: 'success' })
}

/** Add several cards at once («Додати все в кошик») — skips sold/reserved, one toast. */
export function addProductsToCart(cards: ProductCardData[]): void {
  const lang = typeof document !== 'undefined' ? document.documentElement.lang : 'uk'
  const dict = getDictionary(isLocale(lang) ? lang : 'uk')
  let added = 0
  for (const data of cards) {
    const avail = data.availability ?? (data.status === 'sold' ? 'sold' : 'in_stock')
    if (avail !== 'in_stock') continue
    const ok = cartAdd({
      sku: data.sku,
      name: data.name,
      donor: data.model,
      category: data.category ?? null,
      oem: data.oem,
      price: data.price,
      photo: data.photos[0] || null,
      city: data.city,
      maxQty: 1,
    })
    if (ok) {
      trackAddToCart({
        sku: data.sku,
        name: data.name,
        price: data.price,
        qty: 1,
        category: data.category,
        model: data.model,
      })
      added += 1
    }
  }
  if (added > 0) showToast({ title: dict.cart.added, status: 'success' })
}
