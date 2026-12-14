import type { Payload } from 'payload'

import { getPayloadClient } from '@/lib/payload'

import { ImportDirMissing, importRoot } from './dir'
import { ImportError, isImportStaff, type ImportUser } from './service'

/**
 * Shared wrapper of the `/api/product-import/*` routes (batch 26, ARCH §9
 * «права доступа на каждую операцию»): the Payload session user must be admin
 * or manager (`admin: true` — admin only); a state-changing request must come
 * from our own pages (Sec-Fetch-Site / Origin), so a foreign site cannot use the
 * admin's cookie; IMPORT_DIR must be set on the server. Errors → JSON
 * `{ error, ...extra }` with their status; never cached.
 */
const NO_STORE = { 'Cache-Control': 'no-store' }

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: NO_STORE })

function sameOrigin(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site')
  if (site) return site === 'same-origin'
  const origin = request.headers.get('origin')
  if (!origin) return false
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

export async function importRoute(
  request: Request,
  fn: (ctx: { payload: Payload; user: ImportUser }) => Promise<Response>,
  opts: { admin?: boolean; write?: boolean; files?: boolean } = {},
): Promise<Response> {
  try {
    const payload = await getPayloadClient()
    const { user } = await payload.auth({ headers: request.headers })
    const u = user as ImportUser | null
    if (!isImportStaff(u)) return json({ error: 'Немає доступу.' }, 403)
    if (opts.admin && u.role !== 'admin')
      return json({ error: 'Дія доступна лише адміністратору.' }, 403)
    if (opts.write && !sameOrigin(request)) return json({ error: 'Немає доступу.' }, 403)
    // Publishing does not touch files: works without IMPORT_DIR.
    if (opts.files !== false) importRoot()
    return await fn({ payload, user: u })
  } catch (e) {
    if (e instanceof ImportError) return json({ error: e.message, ...e.extra }, e.status)
    if (e instanceof ImportDirMissing) return json({ error: e.message }, 503)
    console.error('[import] route failed', e)
    return json({ error: 'Помилка сервера. Спробуйте ще раз.' }, 500)
  }
}

/** Positive integer id from a route param. */
export function idParam(v: string | undefined): number {
  const n = Number(v)
  if (!Number.isSafeInteger(n) || n <= 0) throw new ImportError('Невірний номер.', 400)
  return n
}
