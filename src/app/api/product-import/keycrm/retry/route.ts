import { retryIssue } from '@/lib/keycrm/checks'
import { idParam, importRoute, json } from '@/lib/product-import/http'

/**
 * «Повторити» in «Не передано в KeyCRM» (batch 26.4, simple form; admin and
 * manager): `POST { id }` takes the «розбіжність» off — the product is checked
 * again by the next link or reconcile. Repeated — `{ retried: false }`.
 */
export const dynamic = 'force-dynamic'

export function POST(request: Request): Promise<Response> {
  return importRoute(
    request,
    async ({ payload }) => {
      const body = (await request.json().catch(() => null)) as { id?: unknown } | null
      const id = idParam(body?.id == null ? undefined : String(body.id))
      return json({ retried: await retryIssue(payload, id) })
    },
    { write: true, files: false },
  )
}
