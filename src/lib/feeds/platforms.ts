import { randomBytes } from 'crypto'

/**
 * Feed platforms of the «Фіди» admin page (STAGE_FEEDS_1). Each has its own
 * secret link key and «нові з дати» in the `feeds` global; the public links
 * themselves come in part 2.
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
