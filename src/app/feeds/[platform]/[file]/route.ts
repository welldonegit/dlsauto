import { connection } from 'next/server'

import { getFeedDocument, getFeedLinkSettings } from '@/lib/data/feeds'
import { feedKeyMatches, isLinkPlatform } from '@/lib/feeds/platforms'

/**
 * Permanent feed links (STAGE_FEEDS_2 §1, FEEDS_MAPPING §4):
 * `/feeds/prom/<key>.xml` (Prom YML) and `/feeds/google/<key>.xml` (Google
 * Merchant RSS). The key is the secret; anything else — unknown platform, wrong
 * or unset key, another extension — is a plain 404 that does not confirm the
 * feed exists. Never indexed: `X-Robots-Tag: noindex` here, `/feeds/` disallowed
 * in robots.txt. `?download=1` serves the same document as an attachment (the
 * «Завантажити файл» button of the «Фіди» page).
 *
 * `connection()` keeps the handler out of build-time prerendering (no DB at
 * build). No cookies / headers are read.
 */

const NOINDEX = { 'X-Robots-Tag': 'noindex, nofollow' }

function notFound(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      ...NOINDEX,
    },
  })
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ platform: string; file: string }> },
): Promise<Response> {
  await connection()
  const { platform, file } = await params
  if (!isLinkPlatform(platform)) return notFound()
  const key = /^([A-Za-z0-9_-]+)\.xml$/.exec(file)?.[1]
  if (!key) return notFound()

  const settings = await getFeedLinkSettings(platform)
  if (!feedKeyMatches(key, settings.key)) return notFound()

  const { xml, count } = await getFeedDocument(platform, settings)
  const download = new URL(request.url).searchParams.get('download') === '1'
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Feed-Items': String(count),
      ...(download ? { 'Content-Disposition': `attachment; filename="${platform}-feed.xml"` } : {}),
      ...NOINDEX,
    },
  })
}
