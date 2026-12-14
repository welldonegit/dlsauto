import { Card } from '@payloadcms/ui'
import type { Payload } from 'payload'
import { formatAdminURL } from 'payload/shared'

import { canSeeAnalytics } from '@/lib/analytics/access'
import { canSeeProductImport } from '@/lib/product-import/access'

type Props = { payload: Payload; user?: { role?: string | null } | null }

/**
 * «Аналітика» and «Імпорт товарів» under the dashboard's collection cards
 * (`admin.components.afterDashboard`): Payload's own Card in the markup and
 * classes of its collection-cards widget, so they look the same. Admin and
 * manager, as the pages and their menu items (which stay).
 */
export default function DashboardLinks({ payload, user }: Props) {
  const adminRoute = payload.config.routes.admin
  const links = [
    canSeeAnalytics(user) && { slug: 'analytics', title: 'Аналітика' },
    canSeeProductImport(user) && { slug: 'product-import', title: 'Імпорт товарів' },
  ].filter((l): l is { slug: string; title: string } => Boolean(l))
  if (!links.length) return null

  return (
    <div className="collections" style={{ marginTop: 'var(--base)' }}>
      <div className="collections__wrap">
        <div className="collections__group">
          <ul className="collections__card-list">
            {links.map((l) => (
              <li key={l.slug}>
                <Card
                  href={formatAdminURL({ adminRoute, path: `/${l.slug}` })}
                  id={`card-${l.slug}`}
                  title={l.title}
                  titleAs="h3"
                />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
