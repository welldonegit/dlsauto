import { buildUnlinkedFile } from '@/lib/keycrm/checks'
import { idParam, importRoute } from '@/lib/product-import/http'

/**
 * The file «Не пов'язані з KeyCRM» (batch 26.4, path Б): `GET ?export=<id>` —
 * the catalog .xlsx of the latest issued export (staff). Refused while
 * «Автопередача» is on and when the reconcile is over an hour old.
 */
export const dynamic = 'force-dynamic'

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export function GET(request: Request): Promise<Response> {
  return importRoute(
    request,
    async ({ payload }) => {
      const id = idParam(new URL(request.url).searchParams.get('export') ?? undefined)
      const { file, count } = await buildUnlinkedFile(payload, id)
      const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Kyiv' }).format(new Date())
      return new Response(new Uint8Array(file), {
        status: 200,
        headers: {
          'Content-Type': XLSX_MIME,
          'Content-Disposition': `attachment; filename="keycrm-ne-poviazani-${day}.xlsx"`,
          'Cache-Control': 'no-store',
          'X-Rows': String(count),
        },
      })
    },
    { files: false },
  )
}
