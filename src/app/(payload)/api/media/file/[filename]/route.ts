import config from '@payload-config'
import { REST_GET } from '@payloadcms/next/routes'

import { mediaCacheControl } from '@/lib/media-url'

/**
 * Media files (`/api/media/file/<name>`) — Payload's own file handler with a
 * browser-cache header on top (STAGE_SPEED_20, owner 09.12; DEV_CONTEXT §2).
 * Payload sets no Cache-Control, and next.config `headers` cannot see the
 * response status (they also win over a route's own header), so the rule lives
 * here: a served file with `?v` (site pages) — a year, immutable; without `?v`
 * (feeds, OG, direct links) — an hour; anything else (missing file, error) —
 * not cached. The generated catch-all `[...slug]` route stays untouched; this
 * more specific segment takes the file requests.
 */
const payloadGet = REST_GET(config)

export async function GET(
  request: Request,
  { params }: { params: Promise<{ filename: string }> },
): Promise<Response> {
  const { filename } = await params
  const res = await payloadGet(request, {
    params: Promise.resolve({ slug: ['media', 'file', filename] }),
  })
  const versioned = new URL(request.url).searchParams.has('v')
  const headers = new Headers(res.headers)
  headers.set('Cache-Control', mediaCacheControl(res.status, versioned))
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}
