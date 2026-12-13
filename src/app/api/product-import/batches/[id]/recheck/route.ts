import { requestRecheck } from '@/lib/product-import/analyze'
import { idParam, importRoute, json } from '@/lib/product-import/http'

/**
 * `POST /api/product-import/batches/<id>/recheck` — «Перевірити ще раз»: the
 * worker redoes the batch check (a model or type was added meanwhile, cards
 * changed). Admin and manager.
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
      await requestRecheck(payload, idParam(id))
      return json({ ok: true })
    },
    { write: true },
  )
}
