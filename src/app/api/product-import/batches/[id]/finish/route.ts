import { finishBatch } from '@/lib/product-import/actions'
import { idParam, importRoute, json } from '@/lib/product-import/http'

/** `POST /api/product-import/batches/<id>/finish` — «Завершити імпорт» (author or admin). */
export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params
  return importRoute(
    request,
    async ({ payload, user }) => {
      await finishBatch(payload, user, idParam(id))
      return json({ ok: true })
    },
    { write: true },
  )
}
