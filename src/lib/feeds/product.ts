import type { AutoDescSeo } from '@/lib/auto-description'
import { availability, type Availability } from '@/lib/rules/availability'
import { isOnSale } from '@/lib/rules/discount'
import type { Brand, Model, Product } from '@/payload-types'

import { productPhotoUrls } from './keycrm-catalog'

/**
 * Shared product → feed values of the Prom and Google links (STAGE_FEEDS_2).
 * Products come populated (depth 2: model → brand, partType, category, photos,
 * pickupPoint).
 */

/** What every feed needs besides the product: site origin and the «Опис» inputs. */
export type FeedContext = {
  siteUrl: string
  seo: AutoDescSeo
  cutoffHour: number | null
  /** Fallback pickup-point name (the default point), as on the product page. */
  defaultCity: string | null
}

const obj = <T>(v: number | T | null | undefined): T | null =>
  v && typeof v === 'object' ? (v as T) : null

export function productAvailability(p: Product): Availability {
  return availability({
    status: p.status,
    quantity: p.quantity,
    inReserve: p.inReserve ?? 0,
    lifecycle: p.lifecycle,
  })
}

/** Image URLs only (a video goes last in `photos[]`), absolute. */
export function feedImages(p: Product, siteUrl: string): string[] {
  return productPhotoUrls(p, siteUrl)
}

/** The car of the part: own model, else the first «також підходить» (as the card badge, Р49). */
export function feedModel(p: Product): Model | null {
  return obj<Model>(p.model) ?? (p.alsoFits ?? []).map((m) => obj<Model>(m)).find(Boolean) ?? null
}

export function feedBrandName(p: Product): string | null {
  return obj<Brand>(feedModel(p)?.brand)?.name ?? null
}

/** First OEM number, trimmed; null when none. */
export function firstOem(p: Product): string | null {
  return p.oem?.find((o) => o?.number?.trim())?.number.trim() ?? null
}

/** Product page URL — the uk canonical `/product/<slug>-<sku>`. */
export function productUrl(p: Product, siteUrl: string): string {
  return `${siteUrl.replace(/\/+$/, '')}/product/${p.slug ?? p.id}-${p.sku}`
}

/**
 * Price before the discount, or null without one. On the site `price` is what
 * the buyer pays and the crossed-out price is «Стара ціна» (`oldPrice`), shown
 * only while it is above the price (`onSale`, DEV_CONTEXT §5) — the feeds use
 * the same pair so they never show a different price than the site.
 */
export function oldPrice(p: Product): number | null {
  return p.onSale && isOnSale(p.price, p.oldPrice) ? (p.oldPrice as number) : null
}

export const relName = (v: unknown): string =>
  (v && typeof v === 'object' ? ((v as { name?: string | null }).name ?? '') : '').trim()

export const relSlug = (v: unknown): string =>
  (v && typeof v === 'object' ? ((v as { slug?: string | null }).slug ?? '') : '').trim()
