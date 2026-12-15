import { getSiteUrl } from '@/lib/env'
import type { Availability } from '@/lib/rules'
import type { Brand, Media, Model, PickupPoint, Product, Review, Setting } from '@/payload-types'

/**
 * schema.org JSON-LD builders (Stage 8b §3, DEV_CONTEXT §8). Each returns a
 * plain object rendered through `<JsonLd>`. Facts come only from data /
 * settings; nothing is invented. Placeholder pickup-point addresses (street
 * still written as `[...]`) are not emitted (prompt §3).
 */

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
 * Organization + an AutoPartsStore per real pickup point (DEV_CONTEXT §8),
 * returned as a `@graph`. A point whose street address is still a `[...]`
 * placeholder keeps its city (addressLocality) but omits the fake street;
 * opening hours are emitted only when both open/close hours are set.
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
  }

  const stores = points.map((p, i) => {
    const addressReal = !isPlaceholderAddress(p.address)
    const hours =
      p.schedule?.openHour != null && p.schedule?.closeHour != null
        ? [
            {
              '@type': 'OpeningHoursSpecification',
              dayOfWeek: dayRange(p.schedule.dayFrom, p.schedule.dayTo),
              opens: hhmm(p.schedule.openHour),
              closes: hhmm(p.schedule.closeHour),
            },
          ]
        : []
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

function hhmm(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

/** schema.org DayOfWeek names for a weekday range (1=Mon … 7=Sun). */
function dayRange(from: string | null | undefined, to: string | null | undefined): string[] {
  const a = Number(from ?? '1')
  const b = Number(to ?? '7')
  const out: string[] = []
  for (let d = a; d <= b; d++) if (DAYS[d]) out.push(`https://schema.org/${DAYS[d]}`)
  return out
}
