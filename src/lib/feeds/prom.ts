import { convertLexicalToHTML } from '@payloadcms/richtext-lexical/html'

import type { LexRoot } from '@/components/ui/RichText'
import { productAutoDescription } from '@/lib/auto-description'
import { condTextToShow, hasRichText, showManualDescription } from '@/lib/description'
import { categorySpecRows } from '@/lib/productCard'
import type { Locale } from '@/i18n/config'
import { conditionLabel } from '@/lib/seo/templates'
import { promGroupFor, promPortalCategory } from '@/integrations/prom/feed-maps'
import { buildPromYml, type PromCategory, type PromOffer } from '@/integrations/prom/yml'
import type { PickupPoint, Product } from '@/payload-types'

import {
  feedImages,
  feedModel,
  firstOem,
  oldPrice,
  productAvailability,
  relSlug,
  type FeedContext,
} from './product'
import { xmlEscape } from './xml'

/**
 * Prom link (STAGE_FEEDS_2 §2, FEEDS_MAPPING §1, Р73/Р74/Р76/Р78): which products
 * go in and with what values.
 *
 * In: only NEW parts — no `promId` (Р73) and created on/after «нові з», when set
 * — not hidden, with a photo (Р76), with a Prom group (STAGE_PROM_FEED_GROUPS: a
 * part without one would need the root group, which a YML file cannot name).
 * Sold and reserved new parts stay in, with `available="false"` (Р74: the feed
 * carries a new part's availability until KeyCRM links the listing).
 */
export function inPromFeed(p: Product, newSince: Date | null, siteUrl: string): boolean {
  return promFeedCandidate(p, newSince, siteUrl) && promGroupOf(p) !== null
}

/** Every rule of {@link inPromFeed} except the group — what «немає групи на Prom» counts. */
function promFeedCandidate(p: Product, newSince: Date | null, siteUrl: string): boolean {
  if ((p.promId ?? '').trim() !== '') return false
  if (productAvailability(p) === 'hidden') return false
  if (newSince && new Date(p.createdAt).getTime() < newSince.getTime()) return false
  return feedImages(p, siteUrl).length > 0
}

/** Prom group of a part: by part type, else by model (own, else first «також підходить»). */
export function promGroupOf(p: Product): { id: string; name: string } | null {
  return promGroupFor(relSlug(p.partType), relSlug(feedModel(p)))
}

/** Manual rich text as HTML (Prom takes HTML inside CDATA). */
function richTextHtml(content: Product['description']): string {
  try {
    return convertLexicalToHTML({ data: content as never, disableContainer: true })
  } catch {
    return ''
  }
}

/**
 * «Опис» of the product page, as HTML: auto paragraph (sold template when sold)
 * → condition text (same suppression rule) → manual description when the
 * product opts in. `p` is the product read in the description's locale, and
 * `locale` the language of the generated words («Стан», warranty, position).
 */
export function promDescription(p: Product, ctx: FeedContext, locale: Locale): string {
  const sold = productAvailability(p) === 'sold'
  const auto = productAutoDescription(ctx.seo, p, {
    sold,
    locale,
    cutoffHour: ctx.cutoffHour,
    defaultCity: ctx.defaultCity,
  })
  const cond = condTextToShow(p.conditionText, conditionLabel(p.conditionLabel, locale))
  const manual = showManualDescription(
    p.showDescription,
    hasRichText(p.description as LexRoot | undefined),
  )
    ? richTextHtml(p.description)
    : ''
  return [auto, cond]
    .filter((s): s is string => !!s && s.trim() !== '')
    .map((s) => `<p>${xmlEscape(s)}</p>`)
    .concat(manual ? [manual] : [])
    .join('\n')
}

/**
 * «Стан» first, then the characteristics as on the page (category values + Prom
 * extras). Prom params have no ru variant in the YML — they stay uk.
 */
export function promParams(p: Product): { name: string; value: string }[] {
  return [
    { name: 'Стан', value: conditionLabel(p.conditionLabel, 'uk') },
    ...categorySpecRows(p).map((r) => ({ name: r.k, value: r.v })),
  ]
}

/**
 * One offer. `uk` and `ru` are the same product read in each locale, `ctxRu`
 * the ru templates / city (ru falls back to uk where empty — the ru template
 * too, so the ru description = uk until it is filled).
 */
export function toPromOffer(
  uk: Product,
  ru: Product,
  ctx: FeedContext,
  ctxRu: FeedContext = ctx,
): PromOffer {
  const a = productAvailability(uk)
  const pickup =
    uk.pickupPoint && typeof uk.pickupPoint === 'object' ? (uk.pickupPoint as PickupPoint) : null
  return {
    sku: uk.sku,
    available: a === 'in_stock',
    quantity: a === 'in_stock' ? uk.quantity : 0,
    name: ru.name,
    nameUa: uk.name,
    description: promDescription(ru, ctxRu, 'ru'),
    descriptionUa: promDescription(uk, ctx, 'uk'),
    price: uk.price,
    oldPrice: oldPrice(uk),
    // Only parts with a group get here (inPromFeed); '' never reaches a file.
    categoryId: promGroupOf(uk)?.id ?? '',
    portalCategoryId: promPortalCategory(relSlug(uk.partType), uk.position),
    pictures: feedImages(uk, ctx.siteUrl),
    mpn: firstOem(uk),
    region: pickup?.name ?? ctx.defaultCity,
    keywords: ru.searchKeywords ?? '',
    keywordsUa: uk.searchKeywords ?? '',
    params: promParams(uk),
  }
}

/**
 * Selection + document. `uk` — products in uk (depth 2); `ruById` — the same
 * products in ru. Categories: only the groups the offers use. `noGroup` — skus
 * that pass every rule but have no Prom group, so are not in the file.
 */
export function promFeed(
  uk: Product[],
  ruById: Map<number, Product>,
  ctx: { uk: FeedContext; ru: FeedContext },
  opts: { newSince: Date | null; now?: Date },
): { xml: string; count: number; noGroup: string[] } {
  const used = new Map<string, PromCategory>()
  const candidates = uk.filter((p) => promFeedCandidate(p, opts.newSince, ctx.uk.siteUrl))
  const offers = candidates
    .filter((p) => promGroupOf(p) !== null)
    .map((p) => {
      const group = promGroupOf(p)
      if (group && !used.has(group.id)) used.set(group.id, group)
      return toPromOffer(p, ruById.get(p.id) ?? p, ctx.uk, ctx.ru)
    })
  return {
    xml: buildPromYml(offers, [...used.values()], opts.now ?? new Date()),
    count: offers.length,
    // Left out for want of a Prom group (owner 18.12: listed on the «Фіди» page).
    noGroup: candidates.filter((p) => promGroupOf(p) === null).map((p) => p.sku),
  }
}
