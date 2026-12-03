import { collapseSpaces, cutByWord, el, xmlEscape } from '@/lib/feeds/xml'

/**
 * Google Merchant Center product feed — XML RSS 2.0 with the `g:` namespace
 * (STAGE_FEEDS_2 §3, FEEDS_MAPPING §3.1). Pure: items in, XML string out; which
 * products go in and their values are decided in `src/lib/feeds/google.ts`.
 */

export const GOOGLE_NS = 'http://base.google.com/ns/1.0'

export type GoogleFeedItem = {
  /** sku — `g:id` (1–50 chars, never changes for a product). */
  id: string
  /** uk name — `g:title` (≤ 150). */
  title: string
  /** uk auto description without the dispatch sentence — `g:description` (≤ 5000). */
  description: string
  link: string
  /** Absolute photo URLs, main first; the first is `g:image_link`. */
  images: string[]
  availability: 'in_stock' | 'out_of_stock'
  /** Full price (before a discount), UAH. */
  price: number
  /** The price the buyer pays, when there is a discount. */
  salePrice: number | null
  condition: 'new' | 'used'
  /** «Категорія > Тип» (uk). */
  productType: string
  /** Car brand — only for original parts (FEEDS_MAPPING §3.2). */
  brand: string | null
  /** First OEM — only for original parts. */
  mpn: string | null
}

export const GOOGLE_LIMITS = { title: 150, description: 5000, brand: 70, mpn: 70 } as const
/** `g:additional_image_link` — up to 10. */
export const GOOGLE_MAX_EXTRA_IMAGES = 10

/** «5589.00 UAH» — ISO 4217 code, dot decimal (spec `price`). */
export function googlePrice(value: number): string {
  return `${value.toFixed(2)} UAH`
}

function itemXml(item: GoogleFeedItem): string {
  const [main, ...extra] = item.images
  const parts = [
    el('g:id', item.id),
    el('g:title', cutByWord(item.title, GOOGLE_LIMITS.title)),
    el('g:description', collapseSpaces(item.description).slice(0, GOOGLE_LIMITS.description)),
    el('g:link', item.link),
    el('g:image_link', main),
    ...extra.slice(0, GOOGLE_MAX_EXTRA_IMAGES).map((u) => el('g:additional_image_link', u)),
    el('g:availability', item.availability),
    el('g:price', googlePrice(item.price)),
    item.salePrice != null && item.salePrice < item.price
      ? el('g:sale_price', googlePrice(item.salePrice))
      : '',
    el('g:condition', item.condition),
    el('g:product_type', item.productType),
    el('g:brand', item.brand ? cutByWord(item.brand, GOOGLE_LIMITS.brand) : null),
    el('g:mpn', item.mpn ? item.mpn.slice(0, GOOGLE_LIMITS.mpn) : null),
  ].filter(Boolean)
  return `<item>\n${parts.map((p) => `  ${p}`).join('\n')}\n</item>`
}

/** The whole feed document. */
export function buildGoogleFeed(
  items: GoogleFeedItem[],
  channel: { title: string; link: string; description: string },
): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<rss version="2.0" xmlns:g="${GOOGLE_NS}">`,
    '<channel>',
    `<title>${xmlEscape(channel.title)}</title>`,
    `<link>${xmlEscape(channel.link)}</link>`,
    `<description>${xmlEscape(channel.description)}</description>`,
    ...items.map(itemXml),
    '</channel>',
    '</rss>',
    '',
  ].join('\n')
}
