import { confirmBatch } from '@/lib/product-import/actions'
import { idParam, importRoute, json } from '@/lib/product-import/http'
import { ImportError } from '@/lib/product-import/service'

/**
 * `POST /api/product-import/batches/<id>/confirm` — «Створити чернетки»
 * (`kind: 'new'`, `similarRowIds` — similar rows the manager ticked) or
 * «Застосувати оновлення» (`kind: 'update'`). Admin and manager (26.2b).
 */
export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params
  return importRoute(
    request,
    async ({ payload }) => {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      if (!body || (body.kind !== 'new' && body.kind !== 'update'))
        throw new ImportError('Невірний запит.')
      const similar = Array.isArray(body.similarRowIds)
        ? body.similarRowIds.map((x) => idParam(String(x)))
        : []
      return json(await confirmBatch(payload, idParam(id), body.kind, similar))
    },
    { write: true },
  )
}
