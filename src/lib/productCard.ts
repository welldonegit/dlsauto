import type { ProductCardData } from '@/components/ProductCard'
import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { hasRichText, showManualDescription } from '@/lib/description'
import { hasDerivedThumb, siteMediaUrl } from '@/lib/media-url'
import { availability, modelYears } from '@/lib/rules'
import { isOnSale } from '@/lib/rules/discount'
import { localizeSpecValues, type SpecValueTable } from '@/lib/spec-values-ru'
import type { Media, Model, Product } from '@/payload-types'

/**
 * Map a Payload Product to the ProductCard's view data (DEV_CONTEXT §4–5). The
 * card is used across New Arrivals, Pickups, SUVs and later the catalog, so this
 * is the single mapping. Brand logos live one depth below `model.brand`, so the
 * caller supplies a resolver built from `getBrands` rather than querying deeper.
 */

function imageUrl(m: number | Media | null | undefined): string | null {
  if (!m || typeof m !== 'object') return null
  if (m.mimeType?.startsWith('video/')) return null // videos (mp4) are quick-view only
  return siteMediaUrl(m, ['card'])
}

/** First video (mp4) among the photos — the inspection clip for the quick-view. */
function videoUrl(photos: Product['photos']): string | null {
  for (const m of photos ?? []) {
    if (m && typeof m === 'object' && m.mimeType?.startsWith('video/')) return m.url ?? null
  }
  return null
}

/** Donor pill label: "Ranger 2006–2012" (name + years, no twin/generation). */
function modelShort(model: Model): string {
  const years = modelYears(model)
  return years ? `${model.name} ${years}` : model.name
}

/**
 * Characteristics rows = category values (`specValues`) followed by the free
 * «Додатково» rows (`specs`). The single source used by both the product page
 * «Характеристики» list and the quick-view so the two never diverge (03.12:
 * specValues empty everywhere, Prom chars live in specs). A «Додатково» row is
 * dropped when it repeats something already shown: «Стан» in any casing (the
 * page/quick-view render condition on their own) or a label that matches a
 * category-template field. Labels/values arrive already localized (ru→uk
 * fallback handled by Payload), like the rest of the product fields.
 */
export function categorySpecRows(
  p: Pick<Product, 'specValues' | 'specs'>,
): { k: string; v: string }[] {
  const norm = (s?: string | null) => (s ?? '').trim().toLowerCase()
  const categoryLabels = new Set((p.specValues ?? []).map((s) => norm(s.label)))
  const extra = (p.specs ?? []).filter((s) => {
    const l = norm(s.label)
    return l !== 'стан' && !categoryLabels.has(l)
  })
  return [...(p.specValues ?? []), ...extra].map((s) => ({ k: s.label, v: s.value }))
}

/**
 * Display form of a multi-value characteristic (owner 06.12). Prom stores
 * multi-choice values joined with «|» («2005|2006|…|2015»). Display only — the
 * DB, search and feeds keep the raw value (the Prom feed reads
 * `categorySpecRows`, not this):
 *  • only four-digit years → consecutive runs collapse to «2005–2015», runs are
 *    joined with «, » («2005, 2007»); a single year stays as is;
 *  • any other value with «|» → parts joined with «, ».
 */
export function formatSpecValue(value: string): string {
  if (!value.includes('|')) return value
  const parts = value
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!parts.length || !parts.every((s) => /^\d{4}$/.test(s))) return parts.join(', ')
  const years = [...new Set(parts.map(Number))].sort((a, b) => a - b)
  const runs: string[] = []
  let start = years[0]
  let prev = years[0]
  for (const y of [...years.slice(1), Number.NaN]) {
    if (y === prev + 1) {
      prev = y
      continue
    }
    runs.push(start === prev ? String(start) : `${start}–${prev}`)
    start = y
    prev = y
  }
  return runs.join(', ')
}

/**
 * The «Характеристики» rows as shown on the product page and in the quick-view:
 * `categorySpecRows` with values passed through `formatSpecValue`. Both surfaces
 * call this, so they never diverge.
 */
export function displaySpecRows(
  p: Pick<Product, 'specValues' | 'specs' | 'category'>,
  specRu?: SpecValueTable,
): { k: string; v: string }[] {
  // ru: select values shown with the template's ru option label (STAGE_RU_4).
  const rows = specRu ? { ...p, specValues: localizeSpecValues(p, specRu) } : p
  return categorySpecRows(rows).map((r) => ({ k: r.k, v: formatSpecValue(r.v) }))
}

export function toProductCardData(
  p: Product,
  locale: Locale,
  brandLogo: (brandId: number) => string | null,
  specRu?: SpecValueTable,
): ProductCardData {
  const ownModel = p.model && typeof p.model === 'object' ? p.model : null
  const alsoFitsModels = (p.alsoFits ?? []).filter(
    (m): m is Model => typeof m === 'object' && m !== null,
  )
  // Badge label/logo fall back to the first «також підходить» model when a part
  // has no primary model (wheels/tyres matched by size, Р49) — never an empty
  // chip (point C).
  const model = ownModel ?? alsoFitsModels[0] ?? null
  const brand = model && model.brand && typeof model.brand === 'object' ? model.brand : null
  const pickup = p.pickupPoint && typeof p.pickupPoint === 'object' ? p.pickupPoint : null
  const prefix = locale === 'uk' ? '' : '/ru'
  const photos = (p.photos ?? []).map(imageUrl).filter((u): u is string => !!u)
  // Every photo has its 400×400 square at the derived address → the card offers
  // it in a srcset (STAGE_SPEED_20). Sent only when true (page-data weight).
  const imageMedia = (p.photos ?? []).filter(
    (m): m is Media => !!m && typeof m === 'object' && !m.mimeType?.startsWith('video/'),
  )
  const thumbs = imageMedia.length > 0 && imageMedia.every(hasDerivedThumb)
  // All compatible models (own model + alsoFits, no cap) for the card «Сумісність» line (Р53).
  const compat = [
    ...(ownModel ? [modelShort(ownModel)] : []),
    ...alsoFitsModels.map(modelShort),
  ].filter((v, i, a) => v && a.indexOf(v) === i)

  return {
    id: p.sku,
    href: `${prefix}/product/${p.slug ?? p.id}-${p.sku}`,
    name: p.name,
    oem: p.oem?.[0]?.number ?? null,
    sku: p.sku,
    price: p.price,
    oldPrice: p.onSale && isOnSale(p.price, p.oldPrice) ? (p.oldPrice as number) : null,
    model: model ? modelShort(model) : '',
    category: p.category && typeof p.category === 'object' ? p.category.name : null,
    warrantyDays: p.warrantyDays ?? 0,
    compat,
    brandLogo: brand ? brandLogo(brand.id) : null,
    status: p.status === 'sold' ? 'sold' : 'in_stock',
    availability: (() => {
      const a = availability({
        status: p.status,
        quantity: p.quantity,
        inReserve: p.inReserve ?? 0,
      })
      return a === 'hidden' ? 'in_stock' : a // hidden never renders as a card
    })(),
    featured: !!p.featured,
    // Sent only when set (page-data weight); shown only in an active season.
    ...(p.seasonalDecor ? { seasonalDecor: true } : {}),
    receivedAt: p.receivedAt ?? null,
    pinnedNew: !!p.pinnedNew,
    popular: false, // top by salesCount — enabled in stage 6 (0 for now)
    photos: photos.length ? photos : [''],
    ...(thumbs ? { thumbs: true } : {}),
    city: pickup?.name ?? '',
    specs: displaySpecRows(p, specRu),
    condition: p.conditionText ?? null,
    conditionLabel: p.conditionLabel
      ? ((getDictionary(locale).condition as Record<string, string>)[p.conditionLabel] ?? null)
      : null,
    // Only what the quick view renders: the manual description travels with the
    // card only when the product opts in (showDescription). Hidden Prom texts stay
    // in the DB/search, never in the page's card data (03.12).
    description: showManualDescription(p.showDescription, hasRichText(p.description))
      ? p.description
      : null,
    showDescription: p.showDescription ?? true,
    video: videoUrl(p.photos),
  }
}

/**
 * Brand id behind a card's model badge — the same model `toProductCardData` puts
 * on the badge (own model, else the first «також підходить»). Works at any query
 * depth: `model.brand` is an object at depth ≥ 2 and a bare id at depth 1.
 */
export function cardBrandId(p: Pick<Product, 'model' | 'alsoFits'>): number | null {
  const own = p.model && typeof p.model === 'object' ? p.model : null
  const also = (p.alsoFits ?? []).find((m): m is Model => typeof m === 'object' && m !== null)
  const model = own ?? also ?? null
  if (!model || model.brand == null) return null
  return typeof model.brand === 'object' ? model.brand.id : model.brand
}

/**
 * Card data as it is stored in the data cache (home blocks): the finished card
 * plus the badge's brand id. The logo is NOT baked in — it comes from `getBrands`
 * after the cache (`withBrandLogo`), exactly as the blocks resolved it before, so a
 * brand-logo edit needs no product-tag reset. Keeping cards (not depth-2 product
 * docs) in the cache keeps each entry far below Next's 2 MB `unstable_cache` limit
 * (render audit 06.12: the SUV block's docs were 1.86 M chars → never cached).
 */
export type CachedCard = ProductCardData & { brandId: number | null }

export function toCachedCard(p: Product, locale: Locale, specRu?: SpecValueTable): CachedCard {
  return { ...toProductCardData(p, locale, () => null, specRu), brandId: cardBrandId(p) }
}

/** Resolve a cached card's brand logo from the `getBrands` logo map (null when absent). */
export function withBrandLogo<C extends CachedCard>(
  card: C,
  logoByBrand: ReadonlyMap<number, string | null>,
): Omit<C, 'brandId'> {
  const { brandId, ...rest } = card
  return { ...rest, brandLogo: brandId != null ? (logoByBrand.get(brandId) ?? null) : null }
}

/**
 * One «Запчастини на пікапи / позашляховики» tab: the model's tab key and label
 * ("Name 2006–2012", the same text as the card badge) and its products as cached
 * cards. `brandId` drives the tab logo, resolved by the caller from `getBrands`.
 */
export function toVehicleCardGroup(
  model: Pick<Model, 'id' | 'slug' | 'name' | 'yearFrom' | 'yearTo' | 'brand'>,
  products: Product[],
  locale: Locale,
  specRu?: SpecValueTable,
): { key: string; label: string; brandId: number | null; cards: CachedCard[] } {
  const brand = model.brand
  return {
    key: model.slug ?? String(model.id),
    label: modelShort(model as Model),
    brandId: brand == null ? null : typeof brand === 'object' ? brand.id : brand,
    cards: products.map((p) => toCachedCard(p, locale, specRu)),
  }
}
