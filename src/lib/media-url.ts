import type { Media } from '@/payload-types'

/**
 * Media file addresses (STAGE_SPEED_20, owner 09.12). Two kinds:
 *
 * - **Site pages** — `siteMediaUrl`: the file URL plus `?v=<media updatedAt>`.
 *   Requests with `?v` are served with a one-year immutable browser cache
 *   (`mediaCacheControl`, route `api/media/file/[filename]`). A file can be rewritten under the same name — a
 *   focal-point / crop edit in the admin regenerates the variants in place — but
 *   that edit updates the media record, so the version and the address change.
 * - **Everything external** — `mediaUrl`: the plain URL, no `?v`. Feeds (Prom,
 *   Google, KeyCRM: the link must end with the file extension), sitemap,
 *   schema.org and Open Graph. Without `?v` the file has a one-hour cache, so a
 *   direct link never sticks to an old photo for long.
 */

export type MediaSize = 'thumb' | 'card' | 'gallery'

type MediaLike = number | Media | null | undefined

/**
 * Plain URL of a media file: the first variant of `sizes` that exists, else the
 * original. No version — for feeds, sitemap, schema.org, OG.
 */
export function mediaUrl(m: MediaLike, sizes: readonly MediaSize[] = []): string | null {
  if (!m || typeof m !== 'object') return null
  for (const s of sizes) {
    const u = m.sizes?.[s]?.url
    if (u) return u
  }
  return m.url ?? null
}

/** `mediaUrl` with the media's version — for `<img>`/`<source>` on site pages. */
export function siteMediaUrl(m: MediaLike, sizes: readonly MediaSize[] = []): string | null {
  const u = mediaUrl(m, sizes)
  return u && m && typeof m === 'object' ? withMediaVersion(u, m.updatedAt) : u
}

/**
 * Append `v=<updatedAt as base-36 ms>` to a media URL. No or unparsable date →
 * the URL unchanged (served with the short cache, never a stale long one).
 */
export function withMediaVersion(url: string, updatedAt: string | null | undefined): string {
  const t = updatedAt ? Date.parse(updatedAt) : NaN
  if (!Number.isFinite(t)) return url
  return `${url}${url.includes('?') ? '&' : '?'}v=${t.toString(36)}`
}

/**
 * Browser cache of a media file response: served file (200 / 206 range) with
 * `?v` — a year, immutable (the address changes with the record); without `?v`
 * — an hour; an error (missing file etc.) — never cached.
 */
export function mediaCacheControl(status: number, versioned: boolean): string {
  if (status !== 200 && status !== 206) return 'no-store'
  return versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'
}
