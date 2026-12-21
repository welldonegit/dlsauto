import type { Locale } from '@/i18n/config'
import { localizeHref } from '@/lib/locale-href'

/**
 * Social / messenger link from settings, or null when it is not set (owner
 * 06.12): an icon shows only for a real link. Empty and the `#` placeholder
 * (kept in the seeded/old settings) both count as «not set».
 */
export function socialHref(v: string | null | undefined): string | null {
  const t = v?.trim()
  return t && t !== '#' ? t : null
}

/**
 * The same link on a page of `locale` (STAGE_RU_5B): a messenger/social link is
 * normally external and passes unchanged; an internal address typed in the admin
 * keeps the page language (`localizeHref`).
 */
export function socialHrefFor(v: string | null | undefined, locale: Locale): string | null {
  const h = socialHref(v)
  return h ? localizeHref(h, locale) : null
}
