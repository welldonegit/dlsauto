import type { DocumentViewServerProps } from 'payload'

import { getSiteUrl } from '@/lib/env'
import { FEED_PLATFORMS, isStaff, type FeedPlatform } from '@/lib/feeds/platforms'
import { isLocalSiteUrl } from '@/lib/feeds/site'

import { FeedsClient, type PlatformState } from './FeedsClient'

/**
 * «Фіди» page (STAGE_FEEDS_1) — replaces the edit view of the `feeds` global.
 * Server component: reads the global and the site origin, hands the client only
 * what it shows (a key is reported as present/absent — its value is not sent,
 * the links come in part 2). Staff only; the global's read access already hides
 * it from anyone else, this is the second gate.
 */
export async function FeedsView({ initPageResult }: DocumentViewServerProps) {
  const { req } = initPageResult
  if (!isStaff(req.user)) {
    return <div style={{ padding: '2rem' }}>Немає доступу.</div>
  }
  const feeds = (await req.payload.findGlobal({ slug: 'feeds', depth: 0 })) as unknown as Record<
    FeedPlatform,
    { key?: string | null; newSince?: string | null } | undefined
  >
  const platforms = Object.fromEntries(
    FEED_PLATFORMS.map((p) => [
      p,
      { hasKey: Boolean(feeds[p]?.key), newSince: feeds[p]?.newSince ?? null },
    ]),
  ) as Record<FeedPlatform, PlatformState>

  const siteUrl = getSiteUrl()
  return (
    <FeedsClient platforms={platforms} siteUrl={siteUrl} siteIsLocal={isLocalSiteUrl(siteUrl)} />
  )
}
