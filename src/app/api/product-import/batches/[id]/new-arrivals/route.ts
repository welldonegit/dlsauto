import { setNewArrivals } from '@/lib/product-import/actions'
import { idParam, importRoute, json } from '@/lib/product-import/http'

/** `POST /api/product-import/batches/<id>/new-arrivals` — `{ on }`, «Нові надходження» (Р38). */
export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params
  return importRoute(
    request,
    async ({ payload }) => {
      const body = (await request.json().catch(() => null)) as { on?: unknown } | null
      await setNewArrivals(payload, idParam(id), body?.on !== false)
      return json({ ok: true })
    },
    { write: true },
  )
}
