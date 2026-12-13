import { idParam, importRoute, json } from '@/lib/product-import/http'
import { ImportError, registerUpload } from '@/lib/product-import/service'

/**
 * `POST /api/product-import/batches/<id>/uploads` — register a file before its
 * parts, or find the unfinished upload of the same file (resume). JSON: `kind`
 * (`table` | `archive`), `fileName`, `size`, `lastModified`, `headSha256`,
 * optional `resumeId`. Answer: `{ id, receivedBytes, resumed }`.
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
      if (!body || (body.kind !== 'table' && body.kind !== 'archive'))
        throw new ImportError('Невірний запит.')
      const result = await registerUpload(payload, idParam(id), {
        kind: body.kind,
        fileName: String(body.fileName ?? '').trim() || 'file',
        size: Number(body.size),
        lastModified: Number.isFinite(Number(body.lastModified)) ? Number(body.lastModified) : null,
        headSha256: String(body.headSha256 ?? ''),
        resumeId: body.resumeId == null ? null : idParam(String(body.resumeId)),
      })
      return json(result)
    },
    { write: true },
  )
}
