import { IMPORT_LIMITS } from '@/lib/product-import/limits'
import { idParam, importRoute, json } from '@/lib/product-import/http'
import { ImportError, removeUpload, writeChunk } from '@/lib/product-import/service'

/**
 * `PUT /api/product-import/uploads/<id>?offset=N` — one part of a file, raw
 * bytes (≤ 8 MB, below the 11 MB proxy limit; not multipart, not a server
 * action), header `X-Chunk-Sha256`. Answer: `{ receivedBytes, complete }`;
 * 409 `{ receivedBytes }` — go on from there.
 * `DELETE` — remove the file from the batch while it still takes files.
 */
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function PUT(request: Request, ctx: Ctx): Promise<Response> {
  const { id } = await ctx.params
  return importRoute(
    request,
    async ({ payload }) => {
      const offset = Number(new URL(request.url).searchParams.get('offset'))
      if (!Number.isSafeInteger(offset) || offset < 0) throw new ImportError('Невірне зміщення.')
      const declared = Number(request.headers.get('content-length'))
      if (declared > IMPORT_LIMITS.chunkBytes) throw new ImportError('Завелика частина.', 413)
      const bytes = new Uint8Array(await request.arrayBuffer())
      const sha = String(request.headers.get('x-chunk-sha256') ?? '').toLowerCase()
      return json(await writeChunk(payload, idParam(id), offset, bytes, sha))
    },
    { write: true },
  )
}

export async function DELETE(request: Request, ctx: Ctx): Promise<Response> {
  const { id } = await ctx.params
  return importRoute(
    request,
    async ({ payload }) => {
      await removeUpload(payload, idParam(id))
      return json({ ok: true })
    },
    { write: true },
  )
}
