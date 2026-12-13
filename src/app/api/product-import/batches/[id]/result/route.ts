import { idParam, importRoute } from '@/lib/product-import/http'
import { attachment, buildResultTable } from '@/lib/product-import/result'

/** `GET /api/product-import/batches/<id>/result` — таблиця-результат: the client's table with articles and «Результат імпорту» (26.2b). */
export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params
  return importRoute(request, async ({ payload }) => {
    const { file, name } = await buildResultTable(payload, idParam(id))
    return new Response(new Uint8Array(file), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': attachment(name),
        'Cache-Control': 'no-store',
      },
    })
  })
}
