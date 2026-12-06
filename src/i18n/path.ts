import type { Locale } from './config'

/**
 * The same page in another locale (DEV_CONTEXT §5: uk without a prefix, ru under
 * /ru; slugs are shared by both languages). Accepts the browser path and the
 * internal `/uk/…` one the middleware rewrites to, whichever `usePathname`
 * reports. The query string is not part of `pathname` — the caller appends it.
 */
export function localePath(pathname: string, to: Locale): string {
  const rest = pathname.replace(/^\/(uk|ru)(?=\/|$)/, '') || '/'
  if (to === 'uk') return rest
  return rest === '/' ? '/ru' : `/ru${rest}`
}
