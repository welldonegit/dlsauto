import type { Metadata } from 'next'

import type { Locale } from '@/i18n/config'
import { getSiteUrl } from '@/lib/env'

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

/** Absolute canonical + hreflang for the given locale and locale-less path. */
export function localeAlternates(
  locale: Locale,
  path: string,
): NonNullable<Metadata['alternates']> {
  return {
    canonical: locale === 'uk' ? path : ruPath(path),
    languages: languageAlternates(path),
  }
}

/** The one metadataBase, from DOMAIN. */
export function metadataBase(): URL {
  return new URL(getSiteUrl())
}

/**
 * Core Metadata for a page: metadataBase + title/description + canonical and
 * hreflang for the given locale-less `path`, plus Open Graph and Twitter Card
 * (Stage 8b §4). `image` (e.g. a product's main photo, relative or absolute) is
 * resolved against metadataBase by Next; without it the Twitter card is a plain
 * summary. The one place title/description become a Next `Metadata` object, so
 * every page's `generateMetadata` stays a few lines.
 */
export function coreMetadata({
  locale,
  path,
  title,
  description,
  image,
}: {
  locale: Locale
  path: string
  title: string
  description: string
  image?: string | null
}): Metadata {
  const url = locale === 'uk' ? path : ruPath(path)
  const images = image ? [{ url: image }] : undefined
  return {
    metadataBase: metadataBase(),
    title,
    description,
    alternates: localeAlternates(locale, path),
    openGraph: {
      type: 'website',
      siteName: 'DLSAuto',
      title,
      description,
      url,
      locale: locale === 'uk' ? 'uk_UA' : 'ru_RU',
      ...(images ? { images } : {}),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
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
