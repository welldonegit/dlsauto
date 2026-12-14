import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { canSeeProductImport } from './access'
import { isImportStaff } from './service'

const NAV_LINK = '/payload/components/product-import/ImportNavLink#ImportNavLink'
const read = (p: string) => readFileSync(path.resolve(process.cwd(), p), 'utf8')

describe('«Імпорт товарів» menu item', () => {
  it('is shown to admin and manager only', () => {
    expect(canSeeProductImport({ role: 'admin' })).toBe(true)
    expect(canSeeProductImport({ role: 'manager' })).toBe(true)
    expect(canSeeProductImport({ role: 'customer' })).toBe(false)
    expect(canSeeProductImport({ role: null })).toBe(false)
    expect(canSeeProductImport(null)).toBe(false)
  })

  it('matches the page access', () => {
    for (const role of ['admin', 'manager', 'customer', null]) {
      expect(canSeeProductImport({ role })).toBe(isImportStaff({ id: 1, role }))
    }
  })

  it('is in afterNavLinks next to «Аналітика» and in the import map', () => {
    const config = read('src/payload.config.ts')
    const after = config.slice(config.indexOf('afterNavLinks:'), config.indexOf('views:'))
    expect(after).toContain('/payload/components/analytics/AnalyticsNavLink#AnalyticsNavLink')
    expect(after).toContain(NAV_LINK)
    expect(read('src/app/(payload)/admin/importMap.js')).toContain(`"${NAV_LINK}"`)
  })
})
