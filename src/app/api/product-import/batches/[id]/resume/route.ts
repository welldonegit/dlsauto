import { idParam, importRoute, json } from '@/lib/product-import/http'
import { resumeStaleBatch } from '@/lib/product-import/service'

/** `POST /api/product-import/batches/<id>/resume` — «Продовжити» a stalled batch, admin. */
export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params
  return importRoute(
    request,
    async ({ payload }) => {
      await resumeStaleBatch(payload, idParam(id))
      return json({ ok: true })
    },
    { write: true, admin: true },
  )
}
