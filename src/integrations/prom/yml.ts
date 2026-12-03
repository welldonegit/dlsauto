import { cdata, collapseSpaces, cutByWord, el, xmlEscape } from '@/lib/feeds/xml'

/**
 * Prom YML link (STAGE_FEEDS_2 §2): format of `docs/integrations/prom/import-yml.md`,
 * values of FEEDS_MAPPING §1.1. Pure: offers in, XML string out; which products
 * go in and their values are decided in `src/lib/feeds/prom.ts`.
 */

export type PromOffer = {
  /** sku — `offer@id` and `<vendorCode>` (Р5/Р21). */
  sku: string
  /** `available="true|false"` — Р74: the feed carries a new part's availability. */
  available: boolean
  /** `<quantity_in_stock>` — 0 when not available. */
  quantity: number
  /** ru name (≤ 110), uk name (≤ 130). */
  name: string
  nameUa: string
  /** HTML, ru / uk — the «Опис» section of the product page. */
  description: string
  descriptionUa: string
  /** The price the buyer pays, UAH. */
  price: number
  /** Crossed-out price when there is a discount. */
  oldPrice: number | null
  /** Group number (`<categoryId>` → `<category id>`). */
  categoryId: string
  /** Marketplace rubric; omitted when null. */
  portalCategoryId: string | null
  /** Absolute image URLs, main first (≤ 10 sent). */
  pictures: string[]
  /** First OEM. */
  mpn: string | null
  /** Pickup point (warehouse city). */
  region: string | null
  keywords: string
  keywordsUa: string
  params: { name: string; value: string }[]
}

export type PromCategory = { id: string; name: string }

export const PROM_LIMITS = {
  name: 110,
  nameUa: 130,
  pictures: 10,
  params: 100,
  keywords: 1024,
  vendorCode: 25,
} as const

/** Keywords: comma list, whitespace collapsed, cut at a comma to ≤ 1024. */
export function promKeywords(s: string | null | undefined): string {
  const text = collapseSpaces(s)
  if (text.length <= PROM_LIMITS.keywords) return text
  const cut = text.slice(0, PROM_LIMITS.keywords + 1)
  const comma = cut.lastIndexOf(',')
  return (comma > 0 ? cut.slice(0, comma) : cutByWord(text, PROM_LIMITS.keywords)).trim()
}

function offerXml(o: PromOffer): string {
  const attrs = `id="${xmlEscape(o.sku)}" available="${o.available ? 'true' : 'false'}" selling_type="r"`
  const parts = [
    el('name', cutByWord(o.name, PROM_LIMITS.name)),
    el('name_ua', cutByWord(o.nameUa, PROM_LIMITS.nameUa)),
    el('categoryId', o.categoryId),
    el('portal_category_id', o.portalCategoryId),
    el('price', o.price),
    o.oldPrice != null && o.oldPrice > o.price ? el('oldprice', o.oldPrice) : '',
    el('currencyId', 'UAH'),
    el('quantity_in_stock', o.available ? Math.max(0, o.quantity) : 0),
    ...o.pictures.slice(0, PROM_LIMITS.pictures).map((u) => el('picture', u)),
    el('vendorCode', o.sku.slice(0, PROM_LIMITS.vendorCode)),
    el('mpn', o.mpn),
    `<description>${cdata(o.description)}</description>`,
    `<description_ua>${cdata(o.descriptionUa)}</description_ua>`,
    o.region ? `<regions>${el('region', o.region)}</regions>` : '',
    el('keywords', promKeywords(o.keywords)),
    el('keywords_ua', promKeywords(o.keywordsUa)),
    ...o.params
      .filter((p) => collapseSpaces(p.name) && collapseSpaces(p.value))
      .slice(0, PROM_LIMITS.params)
      .map((p) =>
        el('param', collapseSpaces(p.value), ` name="${xmlEscape(collapseSpaces(p.name))}"`),
      ),
  ].filter(Boolean)
  return `<offer ${attrs}>\n${parts.map((p) => `  ${p}`).join('\n')}\n</offer>`
}

/** «2026-12-03 14:05» (Kyiv) — the catalog date attribute. */
export function ymlDate(d: Date): string {
  const f = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  return f.format(d).replace('T', ' ')
}

/**
 * The whole document. `categories` — only the groups the offers use (each once,
 * in the order given).
 */
export function buildPromYml(offers: PromOffer[], categories: PromCategory[], date: Date): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE yml_catalog SYSTEM "shops.dtd">',
    `<yml_catalog date="${xmlEscape(ymlDate(date))}">`,
    '<shop>',
    '<categories>',
    ...categories.map((c) => `  <category id="${xmlEscape(c.id)}">${xmlEscape(c.name)}</category>`),
    '</categories>',
    '<offers>',
    ...offers.map(offerXml),
    '</offers>',
    '</shop>',
    '</yml_catalog>',
    '',
  ].join('\n')
}
