import { idParam, importRoute, json } from '@/lib/product-import/http'
import { productPublishState, publishProducts } from '@/lib/product-import/publish'
import { ImportError } from '@/lib/product-import/service'

/**
 * «Опублікувати вибрані» / «Опублікувати» (batch 26, 26.3), admin and manager.
 * `POST { ids }` — publish the drafts that are ready (each checked again);
 * `GET ?id=` — the card's state for the publish buttons.
 */
export const dynamic = 'force-dynamic'

export function GET(request: Request): Promise<Response> {
  return importRoute(
    request,
    async ({ payload }) => {
      const id = idParam(new URL(request.url).searchParams.get('id') ?? undefined)
      return json(await productPublishState(payload, id))
    },
    { files: false },
  )
}

export function POST(request: Request): Promise<Response> {
  return importRoute(
    request,
    async ({ payload }) => {
      const body = (await request.json().catch(() => null)) as { ids?: unknown } | null
      if (!body || !Array.isArray(body.ids)) throw new ImportError('Оберіть товари.', 400)
      return json(await publishProducts(payload, body.ids.map(Number)))
    },
    { write: true, files: false },
  )
}
