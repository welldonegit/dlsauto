import { getSiteUrl } from '@/lib/env'
import { formatTime24 } from '@/lib/hours'
import type { Availability } from '@/lib/rules'
import { isOnSale } from '@/lib/rules/discount'
import { pickupScheduleGroups } from '@/lib/schedule'
import type { Brand, Media, Model, PickupPoint, Product, Review, Setting } from '@/payload-types'

/**
 * schema.org JSON-LD builders (Stage 8b §3, DEV_CONTEXT §8). Each returns a
 * plain object rendered through `<JsonLd>`. Facts come only from data /
 * settings; nothing is invented. Placeholder pickup-point addresses (street
 * still written as `[...]`) are not emitted (prompt §3).
 */

/**
 * Serializes a JSON-LD object for `<script type="application/ld+json">`.
 * `JSON.stringify` leaves `<` as is, so a `</script>` (or `<!--`) inside a
 * string — e.g. a visitor's review text — would close the tag and inject HTML.
 * Escaping `<` as `\u003c` (Next.js JSON-LD guide) keeps the JSON identical
 * once parsed. Every JSON-LD script tag renders through this.
 */
export function jsonLdHtml(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

const SITE = 'DLSAuto'
const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

const obj = <T>(v: number | T | null | undefined): T | null =>
  v && typeof v === 'object' ? (v as T) : null

const mediaUrl = (m: number | Media | null | undefined): string | null =>
  m && typeof m === 'object' ? (m.sizes?.card?.url ?? m.url ?? null) : null

/** schema.org itemCondition URL from the product's condition label. */
function itemCondition(label: Product['conditionLabel'] | null | undefined): string {
  return label === 'new' ? 'https://schema.org/NewCondition' : 'https://schema.org/UsedCondition'
}

function availabilityUrl(a: Availability): string {
  // In stock → InStock; sold → SoldOut; reserved / other → OutOfStock (Р39).
  if (a === 'in_stock') return 'https://schema.org/InStock'
  if (a === 'sold') return 'https://schema.org/SoldOut'
  return 'https://schema.org/OutOfStock'
}

/** schema.org Product + Offer for a product page, with optional AggregateRating/Review. */
export function productJsonLd(args: {
  product: Product
  availability: Availability
  canonicalPath: string
  /** The site's «Опис» text (auto paragraph + shown manual description) — used
   * as schema.org `description` instead of the raw Prom text (owner 03.12). */
  description?: string | null
  reviews?: { reviews: Review[]; average: number; count: number }
}): Record<string, unknown> {
  const { product, availability, canonicalPath } = args
  const origin = getSiteUrl()
  const model = obj<Model>(product.model)
  const brand = model ? obj<Brand>(model.brand) : null
  // Absolute image URLs (Stage 8a §6): Google wants absolute URLs in structured
  // data; media lives at a relative `/api/media/...` path, so resolve it here.
  const images = (product.photos ?? [])
    .map(mediaUrl)
    .filter((u): u is string => !!u)
    .map((u) => (/^https?:\/\//.test(u) ? u : `${origin}${u}`))
    .slice(0, 4)
  const mpn = product.oem?.find((o) => o?.number)?.number?.trim()
  // «Стара ціна» as Google's strikethrough price (merchant listing): only where
  // the site shows it — on sale and open to buy (DEV_CONTEXT §5). The active
  // price stays `Offer.price` without a priceType.
  const strike =
    availability === 'in_stock' && product.onSale && isOnSale(product.price, product.oldPrice)
      ? (product.oldPrice as number)
      : null
  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    sku: product.sku,
    ...(args.description?.trim() ? { description: args.description.trim() } : {}),
    ...(mpn ? { mpn } : {}),
    ...(brand ? { brand: { '@type': 'Brand', name: brand.name } } : {}),
    ...(images.length ? { image: images } : {}),
    offers: {
      '@type': 'Offer',
      price: product.price,
      priceCurrency: 'UAH',
      itemCondition: itemCondition(product.conditionLabel),
      availability: availabilityUrl(availability),
      url: `${origin}${canonicalPath}`,
      ...(strike
        ? {
            priceSpecification: {
              '@type': 'UnitPriceSpecification',
              priceType: 'https://schema.org/StrikethroughPrice',
              price: strike,
              priceCurrency: 'UAH',
            },
          }
        : {}),
      // The shop sells its own parts (merchant listing: the merchant "has to be
      // the seller of the product"). Same @id as the Organization node of the
      // home page / «Контакти», with name + url inline so the product page
      // stands alone (SEO C1).
      seller: {
        '@type': 'Organization',
        '@id': `${origin}/#organization`,
        name: SITE,
        url: origin,
      },
    },
  }
  // Reviews only where they genuinely exist (prompt §3).
  const r = args.reviews
  if (r && r.count > 0) {
    ld.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: Number(r.average.toFixed(1)),
      reviewCount: r.count,
      bestRating: 5,
      worstRating: 1,
    }
    ld.review = r.reviews.slice(0, 5).map((rev) => ({
      '@type': 'Review',
      author: { '@type': 'Person', name: rev.author },
      reviewRating: {
        '@type': 'Rating',
        ratingValue: rev.rating,
        bestRating: 5,
        worstRating: 1,
      },
      ...(rev.text ? { reviewBody: rev.text } : {}),
    }))
  }
  return ld
}

/** schema.org ItemList for a listing (catalog / category / brand / model). */
export function itemListJsonLd(items: { name: string; path: string }[]): Record<string, unknown> {
  const origin = getSiteUrl()
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: items.length,
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      url: `${origin}${it.path}`,
    })),
  }
}

/** True when the address still carries a `[...]` placeholder (not real yet). */
function isPlaceholderAddress(address: string | null | undefined): boolean {
  return !address || /\[.*?\]/.test(address)
}

/**
 * Return policy at the Organization level (STAGE_SEO_AI_PLAN decision 1, С1б;
 * Google «Merchant return policy», read 18.12), mirroring the /warranty page:
 * 14 days from receipt; a part that did not fit — the buyer pays the return
 * shipping (no fixed amount: the buyer ships it, so ReturnFeesCustomerResponsibility,
 * not ReturnShippingFees, which needs an amount); a defect or a wrong part — we
 * pay (FreeReturn). Body parts cut to order are not returnable, but Google has no
 * per-category exception at this level — not expressed (the page says it).
 * Return method and refund type are agreed with the manager — not stated.
 * The window lives in the /warranty text (Payload), no model field — keep in sync.
 */
export const RETURN_WINDOW_DAYS = 14

function returnPolicyJsonLd(origin: string): Record<string, unknown> {
  return {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'UA',
    returnPolicyCountry: 'UA',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: RETURN_WINDOW_DAYS,
    customerRemorseReturnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
    itemDefectReturnFees: 'https://schema.org/FreeReturn',
    merchantReturnLink: `${origin}/warranty`,
  }
}

/**
 * Organization + an AutoPartsStore per real pickup point (DEV_CONTEXT §8),
 * returned as a `@graph`. A point whose street address is still a `[...]`
 * placeholder keeps its city (addressLocality) but omits the fake street;
 * opening hours: one entry per schedule group, none without schedule rows.
 */
export function storeJsonLd(args: {
  settings: Pick<Setting, 'phones' | 'email' | 'messengers' | 'socials'>
  points: PickupPoint[]
}): Record<string, unknown> {
  const origin = getSiteUrl()
  const { settings, points } = args
  const phone = settings.phones?.[0]?.number ?? null
  const sameAs = [
    settings.messengers?.telegram,
    settings.socials?.telegram,
    settings.socials?.instagram,
    settings.socials?.facebook,
    settings.socials?.tiktok,
  ].filter((u): u is string => !!u && /^https?:\/\//.test(u))

  const org: Record<string, unknown> = {
    '@type': 'Organization',
    '@id': `${origin}/#organization`,
    name: SITE,
    url: origin,
    ...(settings.email ? { email: settings.email } : {}),
    ...(phone
      ? {
          contactPoint: {
            '@type': 'ContactPoint',
            telephone: phone,
            contactType: 'customer service',
            areaServed: 'UA',
            availableLanguage: ['uk', 'ru'],
          },
        }
      : {}),
    ...(sameAs.length ? { sameAs } : {}),
    hasMerchantReturnPolicy: returnPolicyJsonLd(origin),
  }

  const stores = points.map((p, i) => {
    const addressReal = !isPlaceholderAddress(p.address)
    // One OpeningHoursSpecification per display group (owner 16.12):
    // «Пн–Пт 9:00–18:00», «Сб 9:00–15:00» → two entries. No rows → none.
    const hours = pickupScheduleGroups(p.schedule).map((g) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: g.days.map((d) => `https://schema.org/${DAYS[d]}`),
      opens: formatTime24(g.open),
      closes: formatTime24(g.close),
    }))
    return {
      '@type': 'AutoPartsStore',
      '@id': `${origin}/#store-${p.id ?? i}`,
      name: `${SITE} — ${p.name}`,
      url: origin,
      parentOrganization: { '@id': `${origin}/#organization` },
      ...(p.phone || phone ? { telephone: p.phone ?? phone } : {}),
      address: {
        '@type': 'PostalAddress',
        ...(addressReal ? { streetAddress: p.address } : {}),
        addressLocality: p.name,
        addressCountry: 'UA',
      },
      ...(p.mapCoords?.lat != null && p.mapCoords?.lng != null
        ? {
            geo: {
              '@type': 'GeoCoordinates',
              latitude: p.mapCoords.lat,
              longitude: p.mapCoords.lng,
            },
          }
        : {}),
      ...(hours.length ? { openingHoursSpecification: hours } : {}),
    }
  })

  return { '@context': 'https://schema.org', '@graph': [org, ...stores] }
}
