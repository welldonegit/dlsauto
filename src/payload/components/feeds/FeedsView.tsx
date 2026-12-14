import type { DocumentViewServerProps } from 'payload'

import { getSiteUrl } from '@/lib/env'
import { feedPath, isStaff, LINK_PLATFORMS, type LinkPlatform } from '@/lib/feeds/platforms'
import { isLocalSiteUrl } from '@/lib/feeds/site'

import { FeedsClient, type LinkState } from './FeedsClient'

/**
 * «Фіди» page (STAGE_FEEDS_1/2) — replaces the edit view of the `feeds` global.
 * Server component: reads the global and the site origin. Staff only (the
 * global's read access already hides it from anyone else, this is the second
 * gate) — so the Prom / Google link paths, key included, are handed to the page
 * to show and copy. KeyCRM has no link: its key is not shown.
 */
export async function FeedsView({ initPageResult }: DocumentViewServerProps) {
  const { req } = initPageResult
  if (!isStaff(req.user)) {
    return <div style={{ padding: '2rem' }}>Немає доступу.</div>
  }
  const feeds = (await req.payload.findGlobal({ slug: 'feeds', depth: 0 })) as unknown as Record<
    LinkPlatform,
    { key?: string | null; newSince?: string | null } | undefined
  >
  const links = Object.fromEntries(
    LINK_PLATFORMS.map((p) => {
      const key = feeds[p]?.key
      return [p, { path: key ? feedPath(p, key) : null, newSince: feeds[p]?.newSince ?? null }]
    }),
  ) as Record<LinkPlatform, LinkState>

  const keycrm = (
    feeds as unknown as {
      keycrm?: { autoTransfer?: boolean | null; autoTransferChangedAt?: string | null }
    }
  ).keycrm
  const siteUrl = getSiteUrl()
  return (
    <FeedsClient
      links={links}
      siteUrl={siteUrl}
      siteIsLocal={isLocalSiteUrl(siteUrl)}
      autoTransfer={{
        on: keycrm?.autoTransfer === true,
        changedAt: keycrm?.autoTransferChangedAt ?? null,
        isAdmin: (req.user as { role?: string | null } | null)?.role === 'admin',
      }}
    />
  )
}
