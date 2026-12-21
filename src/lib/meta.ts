import type { Metadata } from 'next'

import type { Locale } from '@/i18n/config'
import { getSiteUrl } from '@/lib/env'
import { getDictionary } from '@/i18n/dictionaries'

/**
 * Shared page metadata (DEV_CONTEXT §8, STAGE_3A §4). Title/description come
 * from the page's seo* fields with a fallback template; metadataBase from
 * DOMAIN; canonical + hreflang (uk / ru / x-default) are derived from one
 * locale-less path. uk lives at the bare path, ru under /ru.
 */

/** uk path → ru path. "/" stays "/ru"; "/about" → "/ru/about". */
function ruPath(path: string): string {
  return path === '/' ? '/ru' : `/ru${path}`
}

/**
 * hreflang alternates for a locale-less path. x-default points at uk, per
 * DEV_CONTEXT §8.
 */
function languageAlternates(path: string): Record<string, string> {
  return { uk: path, ru: ruPath(path), 'x-default': path }
}

/**
 * Is the ru version open to indexing? (SEO C1, owner decision 15.12 №5.) Tied to
 * the existing `settings.showLanguageSwitcher`: while the switcher is off, ru
 * keeps its uk SEO texts and stays out of the index — no /ru in the sitemap, no
 * hreflang (Google ignores a pair without return links, and a lone uk hreflang
 * says nothing), `noindex` on /ru pages. robots.txt must NOT close /ru: Google
 * would then never see the noindex. Switcher on → everything as before.
 */
export function ruIndexed(settings: { showLanguageSwitcher?: boolean | null } | null | undefined) {
  return !!settings?.showLanguageSwitcher
}

/** robots for a page of `locale`: noindex on ru while ru is closed; else nothing. */
export function localeRobots(locale: Locale, ruOpen: boolean): Metadata['robots'] | undefined {
  return locale === 'ru' && !ruOpen ? { index: false, follow: true } : undefined
}

/**
 * Absolute canonical + hreflang for the given locale and locale-less path.
 * `ruOpen` false → canonical only (self), no hreflang set.
 */
export function localeAlternates(
  locale: Locale,
  path: string,
  ruOpen: boolean,
): NonNullable<Metadata['alternates']> {
  return {
    canonical: locale === 'uk' ? path : ruPath(path),
    ...(ruOpen ? { languages: languageAlternates(path) } : {}),
  }
}

/** The one metadataBase, from DOMAIN. */
export function metadataBase(): URL {
  return new URL(getSiteUrl())
}

/**
 * Parse the listing `?page` query value into a canonical page number, or
 * `undefined` for page 1 / absent / invalid (so the canonical stays the clean
 * path). Shared by every listing route's `generateMetadata` (Stage 8a §4).
 */
export function pageParam(value: string | string[] | undefined): number | undefined {
  const raw = Array.isArray(value) ? value[0] : value
  const n = raw != null ? parseInt(raw, 10) : NaN
  return Number.isFinite(n) && n > 1 ? n : undefined
}

/**
 * Core Metadata for a page: metadataBase + title/description + canonical and
 * hreflang for the given locale-less `path`, plus Open Graph and Twitter Card
 * (Stage 8b §4). `image` (e.g. a product's main photo, relative or absolute) is
 * resolved against metadataBase by Next; without it the Twitter card is a plain
 * summary. The one place title/description become a Next `Metadata` object, so
 * every page's `generateMetadata` stays a few lines.
 *
 * `page` (Stage 8a §4): on a paginated listing, page 2+ gets its OWN canonical
 * (`?page=N`, self-referencing) so deeper pages are indexable in their own right,
 * while filter/sort params are still dropped from the canonical. A page-number
 * suffix keeps the title distinct across the series.
 */
export function coreMetadata({
  locale,
  path,
  title,
  description,
  image,
  page,
  ruOpen,
}: {
  locale: Locale
  path: string
  title: string
  description: string
  image?: string | null
  page?: number
  /** `ruIndexed(settings)` — see there. */
  ruOpen: boolean
}): Metadata {
  const paged = page != null && page > 1
  const canonPath = paged ? `${path}?page=${page}` : path
  const effTitle = paged
    ? getDictionary(locale).meta.paged.replace('{title}', title).replace('{page}', String(page))
    : title
  const url = locale === 'uk' ? canonPath : ruPath(canonPath)
  const images = image ? [{ url: image }] : undefined
  const robots = localeRobots(locale, ruOpen)
  return {
    metadataBase: metadataBase(),
    title: effTitle,
    description,
    alternates: localeAlternates(locale, canonPath, ruOpen),
    ...(robots ? { robots } : {}),
    openGraph: {
      type: 'website',
      siteName: 'DLSAuto',
      title: effTitle,
      description,
      url,
      locale: locale === 'uk' ? 'uk_UA' : 'ru_RU',
      ...(images ? { images } : {}),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title: effTitle,
      description,
      ...(image ? { images: [image] } : {}),
    },
  }
}

/** schema.org FAQPage from the home FAQ block's Q/A (DEV_CONTEXT §8). */
export function faqPageJsonLd(
  items: { question?: string | null; answer?: string | null }[],
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items
      .filter((i) => i.question && i.answer)
      .map((i) => ({
        '@type': 'Question',
        name: i.question,
        acceptedAnswer: { '@type': 'Answer', text: i.answer },
      })),
  }
}

/** schema.org BreadcrumbList for an internal page (DEV_CONTEXT §8). */
export function breadcrumbJsonLd(items: { name: string; path: string }[]): Record<string, unknown> {
  const origin = getSiteUrl()
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: `${origin}${item.path}`,
    })),
  }
}
