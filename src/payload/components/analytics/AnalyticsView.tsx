import { DefaultTemplate } from '@payloadcms/next/templates'
import { Gutter } from '@payloadcms/ui'
import type { AdminViewServerProps } from 'payload'
import type { Pool } from 'pg'

import { isPeriodPreset, rangeLabel, resolvePeriod, dayKey } from '@/lib/analytics/period'
import { loadAnalytics } from '@/lib/analytics/queries'
import { canSeeAnalytics } from '@/lib/analytics/access'

import { AnalyticsClient } from './AnalyticsClient'

/**
 * «Аналітика» (stage 7) — a custom root view at /admin/analytics. Staff only
 * (admin / manager — the roles that read orders). The period comes from the URL
 * (`?period=…&from=…&to=…`); all numbers are aggregated in Postgres
 * (`src/lib/analytics`) and handed to the client part, which only sorts,
 * filters and exports them. Read-only.
 */
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export async function AnalyticsView({
  initPageResult,
  params,
  searchParams,
}: AdminViewServerProps) {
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

  if (!canSeeAnalytics(req.user)) return template(<p>Немає доступу.</p>)

  const preset = first(searchParams?.period)
  const period = resolvePeriod(isPeriodPreset(preset) ? preset : 'month', new Date(), {
    from: first(searchParams?.from),
    to: first(searchParams?.to),
  })
  const pool = (req.payload.db as unknown as { pool: Pool }).pool
  const report = await loadAnalytics(pool, period)

  return template(
    <AnalyticsClient
      report={report}
      preset={period.preset}
      currentLabel={rangeLabel(period.current)}
      previousLabel={rangeLabel(period.previous)}
      customFrom={dayKey(period.current.firstDay)}
      customTo={dayKey(period.current.lastDay)}
      adminRoute={req.payload.config.routes.admin}
    />,
  )
}
