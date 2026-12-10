import { randomUUID } from 'crypto'

import { log } from '@/integrations/http'
import { resolveClientIp } from '@/lib/client-ip'
import { reencodeLeadPhoto } from '@/lib/leads/photo-process'
import { acceptLeadPhoto } from '@/lib/leads/photo-upload'
import { getPayloadClient } from '@/lib/payload'
import { checkRateLimit } from '@/lib/rate-limit'

/**
 * `POST /api/lead-photo` — one photo for «Запитати про деталь» (STAGE_FORMS_24B,
 * owner 10.12). Multipart: `file`, `token` (the form session), `website` (bot
 * trap). The only public upload on the site, so it is a route of its own: the
 * shared server-action body limit (1 MB) stays as it is; the proxy body limit
 * (next.config `proxyClientMaxBodySize`) is raised to 11 MB — one 10 MB photo
 * plus the form fields. Rules and order — src/lib/leads/photo-upload.ts.
 * Answer: `{ ok: true, id }` or `{ ok: false, error }` (`type` | `size` |
 * `count` | `invalid` | `rate_limited` | `server`).
 */
export const dynamic = 'force-dynamic'

export async function POST(request: Request): Promise<Response> {
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return Response.json({ ok: false, error: 'invalid' }, { status: 400 })
  }
  const raw = form.get('file')
  const file = raw instanceof File ? raw : null

  const res = await acceptLeadPhoto(
    {
      token: form.get('token'),
      website: form.get('website'),
      file: file
        ? { size: file.size, bytes: async () => new Uint8Array(await file.arrayBuffer()) }
        : null,
    },
    {
      async countPending(token, since) {
        const payload = await getPayloadClient()
        const r = await payload.count({
          collection: 'lead-photos',
          where: {
            and: [
              { formToken: { equals: token } },
              { lead: { exists: false } },
              { createdAt: { greater_than_equal: since.toISOString() } },
            ],
          },
          overrideAccess: true,
        })
        return r.totalDocs
      },
      process: reencodeLeadPhoto,
      async store(jpeg, token) {
        const payload = await getPayloadClient()
        const doc = await payload.create({
          collection: 'lead-photos',
          data: { formToken: token },
          file: {
            data: jpeg,
            mimetype: 'image/jpeg',
            name: `lead-${randomUUID()}.jpg`,
            size: jpeg.length,
          },
          overrideAccess: true,
          depth: 0,
        })
        return doc.id
      },
      allow: checkRateLimit,
      ip: async () => resolveClientIp(request.headers),
      log: (level, msg) => log('leads', level, msg),
    },
  )
  const status = res.ok
    ? 200
    : res.error === 'rate_limited'
      ? 429
      : res.error === 'server'
        ? 500
        : 400
  return Response.json(res, { status, headers: { 'Cache-Control': 'no-store' } })
}
