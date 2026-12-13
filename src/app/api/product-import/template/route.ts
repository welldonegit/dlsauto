import { importRoute } from '@/lib/product-import/http'
import { buildImportTemplate, loadTemplateData } from '@/lib/product-import/template'

/** `GET /api/product-import/template` — «Завантажити шаблон» (batch 26.1), staff. */
export const dynamic = 'force-dynamic'

export function GET(request: Request): Promise<Response> {
  return importRoute(request, async ({ payload }) => {
    const file = buildImportTemplate(await loadTemplateData(payload))
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Kyiv' }).format(new Date())
    return new Response(new Uint8Array(file), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="dlsauto-import-template-${day}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    })
  })
}
