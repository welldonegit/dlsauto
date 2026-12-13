import { idParam, importRoute } from '@/lib/product-import/http'
import { attachment, buildErrorTable } from '@/lib/product-import/result'

/** `GET /api/product-import/batches/<id>/errors` — only the rows with errors (26.2b). */
export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params
  return importRoute(request, async ({ payload }) => {
    const { file, name } = await buildErrorTable(payload, idParam(id))
    return new Response(new Uint8Array(file), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': attachment(name),
        'Cache-Control': 'no-store',
      },
    })
  })
}
