import { DefaultTemplate } from '@payloadcms/next/templates'
import { Gutter } from '@payloadcms/ui'
import type { AdminViewServerProps } from 'payload'

import { IMPORT_LIMITS } from '@/lib/product-import/limits'
import { isImportStaff } from '@/lib/product-import/service'
import { loadImportState } from '@/lib/product-import/state'

import { ImportClient } from './ImportClient'

/**
 * «Імпорт товарів» (batch 26) — a custom root view at /admin/product-import.
 * Admin and manager. The server hands the first state to the client part, which
 * uploads the files in parts and polls `/api/product-import/state`. Session
 * 26.1: template, uploads, checks of the files; no products are created.
 */
export async function ImportView({ initPageResult, params, searchParams }: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult
  const template = (children: React.ReactNode) => (
    <DefaultTemplate
      i18n={req.i18n}
      locale={locale}
      params={params}
      payload={req.payload}
      permissions={permissions}
      searchParams={searchParams}
      user={req.user ?? undefined}
      visibleEntities={visibleEntities}
    >
      <Gutter>{children}</Gutter>
    </DefaultTemplate>
  )
  const user = req.user as { id: number; role?: string | null } | null
  if (!isImportStaff(user)) return template(<p>Немає доступу.</p>)
  const state = await loadImportState(req.payload)
  return template(
    <ImportClient
      initial={state}
      userId={Number(user.id)}
      isAdmin={user.role === 'admin'}
      limits={{
        chunkBytes: IMPORT_LIMITS.chunkBytes,
        headBytes: IMPORT_LIMITS.headBytes,
        tableBytes: IMPORT_LIMITS.tableBytes,
        archiveBytes: IMPORT_LIMITS.archiveBytes,
        archivesPerBatch: IMPORT_LIMITS.archivesPerBatch,
      }}
    />,
  )
}
