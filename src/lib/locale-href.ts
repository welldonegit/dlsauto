import type { Locale } from '@/i18n/config'

/**
 * A link typed in the admin (block buttons, «Гарячі пропозиції» banners, rich
 * text, settings) as the storefront should output it on a page of `locale`
 * (STAGE_RU_5B). On ru an internal page address — starts with a single «/», is
 * not an API/admin/build path and not a file — gets the `/ru` prefix, so a /ru
 * visitor stays on /ru. Everything else passes through unchanged: uk pages,
 * external links (http(s)://, //host), anchors (#…), tel:, mailto:, viber:,
 * files (`/docs/a.pdf`, `/images/x.jpg`), `/api/…`, and addresses already
 * under `/ru`. The non-page rules mirror `isPageRoute` in src/middleware.ts.
 */
export function localizeHref(href: string, locale: Locale): string {
  if (locale === 'uk') return href
  if (!href.startsWith('/') || href.startsWith('//')) return href
  const path = href.replace(/[?#].*$/, '')
  if (path === '/ru' || path.startsWith('/ru/')) return href
  if (/^\/(api|admin|_next)(\/|$)/.test(path)) return href
  if (/\.[^/]+$/.test(path)) return href // a file
  // "/" and "/?q" / "/#x" → "/ru", "/ru?q", "/ru#x" (no "/ru/" with a bare slash)
  return path === '/' ? '/ru' + href.slice(1) : '/ru' + href
}
