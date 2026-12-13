import { idParam, importRoute, json } from '@/lib/product-import/http'
import { cancelBatch } from '@/lib/product-import/service'

/** `POST /api/product-import/batches/<id>/cancel` — the author or an admin. */
export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params
  return importRoute(
    request,
    async ({ payload, user }) => {
      await cancelBatch(payload, user, idParam(id))
      return json({ ok: true })
    },
    { write: true },
  )
}
