import {
  batchesWithPublished,
  isCheckKind,
  latestChecks,
  mayQueue,
  queueCheck,
} from '@/lib/keycrm/checks'
import { importRoute, json } from '@/lib/product-import/http'
import { ImportError } from '@/lib/product-import/service'

/**
 * KeyCRM tasks of the «Фіди» page (batch 26.4, path Б). `GET` — the latest
 * task of each kind and the batches for the file filter (staff). `POST { kind,
 * batch? }` — queue «Звірити з KeyCRM» / «Прив'язати знайдені» (admin only) or
 * the file «Не пов'язані з KeyCRM» (staff); the worker runs it. One task at a
 * time — 409 while one is queued or running.
 */
export const dynamic = 'force-dynamic'

export function GET(request: Request): Promise<Response> {
  return importRoute(
    request,
    async ({ payload }) => {
      const [checks, batches] = await Promise.all([
        latestChecks(payload),
        batchesWithPublished(payload),
      ])
      return json({ checks, batches })
    },
    { files: false },
  )
}

export function POST(request: Request): Promise<Response> {
  return importRoute(
    request,
    async ({ payload, user }) => {
      const body = (await request.json().catch(() => null)) as {
        kind?: unknown
        batch?: unknown
      } | null
      if (!body || !isCheckKind(body.kind)) throw new ImportError('Невідома дія.', 400)
      if (!mayQueue(body.kind, user.role))
        throw new ImportError('Дія доступна лише адміністратору.', 403)
      const batch = Number(body.batch)
      const id = await queueCheck(
        payload,
        body.kind,
        user,
        Number.isSafeInteger(batch) && batch > 0 ? batch : null,
      )
      return json({ id })
    },
    { write: true, files: false },
  )
}
