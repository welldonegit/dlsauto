'use client'

import { Link, useAuth, useConfig } from '@payloadcms/ui'
import { usePathname } from 'next/navigation'

/** «Імпорт товарів» item of the admin menu (batch 26), admin and manager. */
export function ImportNavLink() {
  const { user } = useAuth()
  const { config } = useConfig()
  const pathname = usePathname()
  const role = (user as { role?: string | null } | null)?.role
  if (role !== 'admin' && role !== 'manager') return null
  const href = `${config.routes.admin}/product-import`
  const label = (
    <>
      {pathname === href ? <div className="nav__link-indicator" /> : null}
      <span className="nav__link-label">Імпорт товарів</span>
    </>
  )
  return pathname === href ? (
    <div className="nav__link" id="nav-product-import">
      {label}
    </div>
  ) : (
    <Link className="nav__link" href={href} id="nav-product-import" prefetch={false}>
      {label}
    </Link>
  )
}
