import { createHash, randomBytes, timingSafeEqual } from 'crypto'

/**
 * Feed platforms of the «Фіди» admin page (STAGE_FEEDS_1). Each has its own
 * secret link key and «нові з дати» in the `feeds` global. Prom and Google have
 * a permanent link `/feeds/<platform>/<key>.xml` (STAGE_FEEDS_2); KeyCRM has
 * files only.
 */
export const FEED_PLATFORMS = ['prom', 'google', 'keycrm'] as const
export type FeedPlatform = (typeof FEED_PLATFORMS)[number]

export const FEED_PLATFORM_LABEL: Record<FeedPlatform, string> = {
  prom: 'Prom',
  google: 'Google Merchant Center',
  keycrm: 'KeyCRM',
}

export function isFeedPlatform(v: unknown): v is FeedPlatform {
  return typeof v === 'string' && (FEED_PLATFORMS as readonly string[]).includes(v)
}

/** A new secret link key: 32 random bytes, base64url → 43 characters (≥ 32). */
export function generateFeedKey(): string {
  return randomBytes(32).toString('base64url')
}

/** Staff = admin or manager (the only roles; DEV_CONTEXT §4 access). */
export function isStaff(user: { role?: string | null } | null | undefined): boolean {
  return user?.role === 'admin' || user?.role === 'manager'
}

/**
 * Does this user see «Службове (разові операції запуску)» on the «Фіди» page?
 * Admin only; a manager sees just the daily block (owner 20.12, STAGE_FEEDS_SIMPLE).
 */
export function canSeeFeedsService(user: { role?: string | null } | null | undefined): boolean {
  return user?.role === 'admin'
}

/** Platforms with a permanent feed link. */
export const LINK_PLATFORMS = ['prom', 'google'] as const
export type LinkPlatform = (typeof LINK_PLATFORMS)[number]

export function isLinkPlatform(v: unknown): v is LinkPlatform {
  return typeof v === 'string' && (LINK_PLATFORMS as readonly string[]).includes(v)
}

/** Path of a feed link: `/feeds/prom/<key>.xml`. */
export function feedPath(platform: LinkPlatform, key: string): string {
  return `/feeds/${platform}/${key}.xml`
}

/**
 * Does the key from the URL match the stored one? Constant time: both sides are
 * hashed first, so neither the content nor the length leaks through timing. No
 * stored key → never.
 */
export function feedKeyMatches(given: string, stored: string | null | undefined): boolean {
  if (!stored) return false
  const a = createHash('sha256').update(given, 'utf8').digest()
  const b = createHash('sha256').update(stored, 'utf8').digest()
  return timingSafeEqual(a, b)
}
