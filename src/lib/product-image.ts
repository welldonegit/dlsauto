/**
 * Product photo vs placeholder — ONE decision used everywhere a product image is
 * shown (card, quick-view, gallery, cart, checkout, Обране, Порівняння, search
 * suggestions, «Ви дивилися»). A part with no photo shows the owner's placeholder
 * (client 02.12) in the same slot; the placeholder never carries the «Фото
 * реальної деталі» badge or the zoom control, its alt is «Фото деталі відсутнє»
 * (dict `product.photoMissingAlt`), and it is never emitted as the product image
 * in schema.org / Open Graph.
 *
 * The file is a static asset the owner placed in the repo (public/images/).
 */

// Static placeholder assets (owner-supplied original, kept for the large gallery
// frame; a lighter card-sized copy for the many small slots — cards, thumbs,
// cart, search). Both generated from public/images/product-placeholder.jpg.
export const PRODUCT_PLACEHOLDER = '/images/product-placeholder.jpg'
export const PRODUCT_PLACEHOLDER_CARD = '/images/product-placeholder-card.jpg'

/**
 * Resolve a product image URL to what should actually be rendered: the real
 * photo, or the placeholder when there is none. `isPlaceholder` lets the caller
 * drop the «реальна деталь» badge / zoom and swap the alt. `variant` picks the
 * placeholder size — `card` (default, small slots) or `gallery` (main frame).
 */
export function productImageSrc(
  url: string | null | undefined,
  variant: 'card' | 'gallery' = 'card',
): {
  src: string
  isPlaceholder: boolean
} {
  const u = (url ?? '').trim()
  if (u) return { src: u, isPlaceholder: false }
  return {
    src: variant === 'gallery' ? PRODUCT_PLACEHOLDER : PRODUCT_PLACEHOLDER_CARD,
    isPlaceholder: true,
  }
}

/** True when the product has at least one real (non-empty) photo URL. */
export function hasProductPhoto(urls: readonly (string | null | undefined)[]): boolean {
  return urls.some((u) => !!(u ?? '').trim())
}
