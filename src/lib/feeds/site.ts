/**
 * Is this site origin unusable for links handed to other services (KeyCRM keeps
 * photo LINKS, not files — FEEDS_MAPPING §2.2)? Empty, unparsable, localhost or
 * a loopback address → yes.
 */
export function isLocalSiteUrl(url: string | null | undefined): boolean {
  if (!url) return true
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return true
  }
  return (
    host === '' ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '[::1]' ||
    host === '::1' ||
    /^127\./.test(host)
  )
}

/** Absolute URL for a media path on this site (`/api/media/file/x.jpg`). */
export function absoluteUrl(siteUrl: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  return siteUrl.replace(/\/+$/, '') + (path.startsWith('/') ? path : `/${path}`)
}
