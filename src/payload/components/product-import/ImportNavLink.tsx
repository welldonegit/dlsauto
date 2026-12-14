'use client'

import { Link, useAuth, useConfig } from '@payloadcms/ui'
import { usePathname } from 'next/navigation'

import { canSeeProductImport } from '@/lib/product-import/access'

/** «Імпорт товарів» item of the admin menu (batch 26), admin and manager. */
export function ImportNavLink() {
  const { user } = useAuth()
  const { config } = useConfig()
  const pathname = usePathname()
  if (!canSeeProductImport(user as { role?: string | null } | null)) return null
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
