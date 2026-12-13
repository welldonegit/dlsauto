import { setRowType } from '@/lib/product-import/actions'
import { idParam, importRoute, json } from '@/lib/product-import/http'

/**
 * `POST /api/product-import/batches/<id>/rows/<rowId>/type` — `{ typeId }`
 * (null — clear): the type of a row whose type was not recognized (В16).
 */
export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string; rowId: string }> },
): Promise<Response> {
  const { id, rowId } = await ctx.params
  return importRoute(
    request,
    async ({ payload }) => {
      const body = (await request.json().catch(() => null)) as { typeId?: unknown } | null
      const typeId =
        body?.typeId == null || body.typeId === '' ? null : idParam(String(body.typeId))
      await setRowType(payload, idParam(id), idParam(rowId), typeId)
      return json({ ok: true })
    },
    { write: true },
  )
}
