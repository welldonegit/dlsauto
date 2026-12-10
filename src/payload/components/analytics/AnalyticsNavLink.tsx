'use client'

import { Link, useAuth, useConfig } from '@payloadcms/ui'
import { usePathname } from 'next/navigation'

import { canSeeAnalytics } from '@/lib/analytics/access'

/** «Аналітика» item of the admin menu (stage 7), in the nav's own link style. */
export function AnalyticsNavLink() {
  const { user } = useAuth()
  const { config } = useConfig()
  const pathname = usePathname()
  if (!canSeeAnalytics(user as { role?: string | null } | null)) return null
  const href = `${config.routes.admin}/analytics`
  const label = (
    <>
      {pathname === href ? <div className="nav__link-indicator" /> : null}
      <span className="nav__link-label">Аналітика</span>
    </>
  )
  return pathname === href ? (
    <div className="nav__link" id="nav-analytics">
      {label}
    </div>
  ) : (
    <Link className="nav__link" href={href} id="nav-analytics" prefetch={false}>
      {label}
    </Link>
  )
}
