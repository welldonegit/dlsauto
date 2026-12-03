import { NextResponse } from 'next/server'

import {
  allowedTag,
  INTERNAL_TOKEN_HEADER,
  internalTokenMatches,
  revalidateNow,
} from '@/lib/keycrm/revalidate'

/**
 * Worker → web cache invalidation (ADR 0009, stage 6). The worker writes stock
 * outside Next's request scope, so it asks here. Token derived from
 * PAYLOAD_SECRET; a wrong token → 404. Only product tags are accepted.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  if (!internalTokenMatches(request.headers.get(INTERNAL_TOKEN_HEADER))) {
    return new NextResponse(null, { status: 404, headers: NO_STORE })
  }
  const body = (await request.json().catch(() => null)) as { tags?: unknown } | null
  const tags = Array.isArray(body?.tags)
    ? body.tags.filter((t): t is string => typeof t === 'string' && allowedTag(t)).slice(0, 500)
    : []
  revalidateNow(tags)
  return NextResponse.json({ ok: true, tags: tags.length }, { headers: NO_STORE })
}
