'use client'

import { showToast } from '@/components/ui/ToastHost'
import { isLocale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { wishlistToggle } from '@/lib/wishlist'

/**
 * Heart click from anywhere (ProductCard, QuickView, product page buy actions and
 * sticky bar). Toggles the wishlist; an add fires the localized «Додано в обране»
 * toast with the part name (owner 05.12, text from the DLSHeaderHero export).
 * A removal stays silent — on the «Обране» page too (no toast, no undo, owner
 * 02.12). Locale comes from `<html lang>`, as in `addProductToCart`. Returns the
 * new state.
 */
export function toggleWishlist(item: { id: string; name: string }): boolean {
  const on = wishlistToggle(item.id)
  if (on) {
    const lang = typeof document !== 'undefined' ? document.documentElement.lang : 'uk'
    const dict = getDictionary(isLocale(lang) ? lang : 'uk')
    showToast({ title: dict.wishlist.added, description: item.name, status: 'success' })
  }
  return on
}
