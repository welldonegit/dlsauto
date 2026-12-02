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

/** Static placeholder asset (owner-supplied). */
export const PRODUCT_PLACEHOLDER = '/images/product-placeholder.jpg'

/**
 * Resolve a product image URL to what should actually be rendered: the real
 * photo, or the placeholder when there is none. `isPlaceholder` lets the caller
 * drop the «реальна деталь» badge / zoom and swap the alt.
 */
export function productImageSrc(url: string | null | undefined): {
  src: string
  isPlaceholder: boolean
} {
  const u = (url ?? '').trim()
  return u ? { src: u, isPlaceholder: false } : { src: PRODUCT_PLACEHOLDER, isPlaceholder: true }
}

/** True when the product has at least one real (non-empty) photo URL. */
export function hasProductPhoto(urls: readonly (string | null | undefined)[]): boolean {
  return urls.some((u) => !!(u ?? '').trim())
}
