import { idParam, importRoute, json } from '@/lib/product-import/http'
import { unpublishProduct } from '@/lib/product-import/publish'

/**
 * «Повернути в чернетку» (batch 26, 26.3), admin and manager: a published new
 * product that is not open yet. `POST { id }`. KeyCRM is not touched.
 */
export const dynamic = 'force-dynamic'

export function POST(request: Request): Promise<Response> {
  return importRoute(
    request,
    async ({ payload }) => {
      const body = (await request.json().catch(() => null)) as { id?: unknown } | null
      await unpublishProduct(payload, idParam(String(body?.id ?? '')))
      return json({ ok: true })
    },
    { write: true, files: false },
  )
}
