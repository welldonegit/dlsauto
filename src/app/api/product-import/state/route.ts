import { importRoute, json } from '@/lib/product-import/http'
import { loadImportState } from '@/lib/product-import/state'

/** `GET /api/product-import/state` — what the import page shows (polled), staff. */
export const dynamic = 'force-dynamic'

export function GET(request: Request): Promise<Response> {
  return importRoute(request, async ({ payload }) => json(await loadImportState(payload)))
}
