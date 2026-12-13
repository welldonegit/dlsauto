import { importRoute, json } from '@/lib/product-import/http'
import { startBatch } from '@/lib/product-import/service'

/** `POST /api/product-import/batches` — start a batch (one active at a time), staff. */
export const dynamic = 'force-dynamic'

export function POST(request: Request): Promise<Response> {
  return importRoute(
    request,
    async ({ payload, user }) => json({ id: await startBatch(payload, user) }),
    { write: true },
  )
}
