import { deleteBatchDrafts } from '@/lib/product-import/actions'
import { idParam, importRoute, json } from '@/lib/product-import/http'

/**
 * `POST /api/product-import/batches/<id>/delete-drafts` — «Видалити чернетки
 * партії»: only never-published drafts of this batch not linked with KeyCRM.
 */
export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params
  return importRoute(
    request,
    async ({ payload }) => json(await deleteBatchDrafts(payload, idParam(id))),
    { write: true },
  )
}
