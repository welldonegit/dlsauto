import { describe, expect, it } from 'vitest'

import { STATUS_BY_GROUP } from '@/integrations/keycrm/order-map'

import { toCsv } from './csv'
import { kpis, pctChange, statusRow, top, type GroupTotals } from './metrics'
import { kyivMidnight, resolvePeriod } from './period'
import { BASE_CTE, modelLabel, toGroupTotals, toProductRows } from './queries'
import { STATUS_GROUP_SQL, STATUS_TEXT_GROUP, statusGroup } from './status'

const synced = (status: string | null) => ({ status, syncStatus: 'synced', keycrmId: '42' })

/** Is an order with this creation instant inside the range? (the SQL's `>= from AND < to`) */
const inRange = (at: Date, r: { from: Date; to: Date }) => at >= r.from && at < r.to

describe('status groups', () => {
  it('every KeyCRM status text has a group', () => {
    for (const text of Object.values(STATUS_BY_GROUP)) {
      expect(STATUS_TEXT_GROUP[text]).toBeDefined()
    }
  })

  it('completed vs cancelled', () => {
    expect(statusGroup(synced('виконано'))).toBe('completed')
    expect(statusGroup(synced('скасовано'))).toBe('cancelled')
    expect(statusGroup(synced('в обробці'))).toBe('inWork')
    expect(statusGroup(synced('відправлено'))).toBe('inWork')
    expect(statusGroup(synced('нове'))).toBe('placed')
    const totals: GroupTotals[] = [
      { group: 'completed', orders: 2, amount: 3000, qty: 3 },
      { group: 'cancelled', orders: 5, amount: 9000, qty: 5 },
    ]
    expect(kpis(totals)).toEqual({ sales: 3000, orders: 2, items: 3, avgCheck: 1500 })
    expect(statusRow(totals).cancelled).toEqual({ orders: 5, amount: 9000 })
  })

  it('an order not passed to KeyCRM is «оформлено», not a sale', () => {
    expect(statusGroup({ status: null, syncStatus: 'pending' })).toBe('placed')
    expect(statusGroup({ status: 'виконано', syncStatus: 'failed' })).toBe('placed')
    // a webhook already linked it → KeyCRM knows it
    expect(statusGroup({ status: 'виконано', syncStatus: 'failed', keycrmId: '7' })).toBe(
      'completed',
    )
  })

  it('cancelled on the site (cancel button, expired monoPay) → «скасовано» (owner 10.12)', () => {
    expect(statusGroup({ status: 'скасовано', syncStatus: 'pending' })).toBe('cancelled')
    expect(statusGroup({ status: 'не оплачено', syncStatus: 'pending' })).toBe('cancelled')
  })

  it('unknown status text → «оформлено»', () => {
    expect(statusGroup(synced('щось нове'))).toBe('placed')
  })

  it('an order that later became «Виконано» is a sale on its creation date', () => {
    const period = resolvePeriod('month', new Date('2026-12-10T12:00:00Z'))
    const createdAt = new Date('2026-12-02T09:00:00Z')
    // placed when created, completed a week later — the current status counts
    expect(statusGroup(synced('нове'))).toBe('placed')
    expect(statusGroup(synced('виконано'))).toBe('completed')
    expect(inRange(createdAt, period.current)).toBe(true)
    // the creation date, not the close date, decides the period
    const nextMonth = resolvePeriod('month', new Date('2027-01-05T12:00:00Z'))
    expect(inRange(createdAt, nextMonth.current)).toBe(false)
  })

  it('an order that went «Виконано» → «Скасовано» leaves the sales', () => {
    const before = kpis([
      { group: statusGroup(synced('виконано')), orders: 1, amount: 900, qty: 1 },
    ])
    const after = kpis([
      { group: statusGroup(synced('скасовано')), orders: 1, amount: 900, qty: 1 },
    ])
    expect(before.sales).toBe(900)
    expect(after).toEqual({ sales: 0, orders: 0, items: 0, avgCheck: null })
  })

  it('the SQL CASE carries every status text', () => {
    for (const text of Object.keys(STATUS_TEXT_GROUP))
      expect(STATUS_GROUP_SQL).toContain(`'${text}'`)
  })
})

describe('site orders', () => {
  it('every order of the site counts — checkout or made in the admin (owner 10.12)', () => {
    // no filter on the order's origin: only the period bounds the base set
    expect(BASE_CTE).not.toMatch(/idempotency_key/)
    expect(BASE_CTE).toMatch(/WHERE o\.created_at >= \$1 AND o\.created_at < \$2\n/)
    // an admin-made order without status and not sent to KeyCRM is «оформлено»
    expect(statusGroup({ status: null, syncStatus: 'pending', keycrmId: null })).toBe('placed')
  })
})

describe('periods (Kyiv time, creation date)', () => {
  it('boundary: Kyiv midnight, half-open range', () => {
    // 10.12.2026, winter: Kyiv = UTC+2
    const p = resolvePeriod('today', new Date('2026-12-10T08:00:00Z'))
    expect(p.current.from.toISOString()).toBe('2026-12-09T22:00:00.000Z')
    expect(p.current.to.toISOString()).toBe('2026-12-10T22:00:00.000Z')
    expect(inRange(new Date('2026-12-09T22:00:00.000Z'), p.current)).toBe(true) // 00:00 Kyiv
    expect(inRange(new Date('2026-12-09T21:59:59.999Z'), p.current)).toBe(false) // 23:59 the day before
    expect(inRange(new Date('2026-12-10T22:00:00.000Z'), p.current)).toBe(false) // next day
  })

  it('a UTC-evening order belongs to the next Kyiv day', () => {
    const p = resolvePeriod('today', new Date('2026-12-10T23:30:00Z')) // 01:30 Kyiv on 11.12
    expect(p.current.firstDay).toEqual({ y: 2026, m: 12, d: 11 })
  })

  it('summer time: Kyiv = UTC+3', () => {
    expect(kyivMidnight({ y: 2026, m: 7, d: 1 }).toISOString()).toBe('2026-06-30T21:00:00.000Z')
  })

  it('presets and the comparison year', () => {
    const now = new Date('2026-12-10T08:00:00Z')
    const week = resolvePeriod('7d', now)
    expect(week.current.firstDay).toEqual({ y: 2026, m: 12, d: 4 })
    expect(week.previous.firstDay).toEqual({ y: 2025, m: 12, d: 4 })
    const last = resolvePeriod('lastMonth', now)
    expect(last.current.firstDay).toEqual({ y: 2026, m: 11, d: 1 })
    expect(last.current.lastDay).toEqual({ y: 2026, m: 11, d: 30 })
    const year = resolvePeriod('year', now)
    expect(year.current.firstDay).toEqual({ y: 2026, m: 1, d: 1 })
    expect(year.previous.lastDay).toEqual({ y: 2025, m: 12, d: 10 })
  })

  it('custom range: inclusive, swapped if reversed, broken → today', () => {
    const now = new Date('2026-12-10T08:00:00Z')
    const p = resolvePeriod('custom', now, { from: '2026-12-05', to: '2026-12-01' })
    expect(p.current.firstDay).toEqual({ y: 2026, m: 12, d: 1 })
    expect(p.current.lastDay).toEqual({ y: 2026, m: 12, d: 5 })
    expect(resolvePeriod('custom', now, { from: '2026-02-30', to: 'x' }).preset).toBe('today')
  })

  it('29 Feb compares with 28 Feb', () => {
    const p = resolvePeriod('today', new Date('2028-02-29T10:00:00Z'))
    expect(p.previous.firstDay).toEqual({ y: 2027, m: 2, d: 28 })
  })
})

describe('percent change', () => {
  it('empty comparison period → null («—»), not 0 %', () => {
    expect(pctChange(1500, 0)).toBeNull()
    expect(pctChange(0, 0)).toBeNull()
    expect(pctChange(1500, null)).toBeNull()
    expect(pctChange(null, 1000)).toBeNull()
  })
  it('rounded to 0.1', () => {
    expect(pctChange(1500, 1000)).toBe(50)
    expect(pctChange(1000, 3000)).toBe(-66.7)
    expect(pctChange(0, 1000)).toBe(-100)
  })
})

describe('rows and output', () => {
  it('pg numerics come back as strings', () => {
    expect(toGroupTotals([{ grp: 'completed', orders: 1, amount: '5589', qty: '2' }])).toEqual([
      { group: 'completed', orders: 1, amount: 5589, qty: 2 },
    ])
    expect(toProductRows([{ id: null, qty: '1', amount: '10', orders: 1 }])[0]).toMatchObject({
      name: 'Видалений товар',
      sku: '—',
      category: 'Без категорії',
    })
  })
  it('model label carries the years (two Navaras)', () => {
    expect(modelLabel('Navara', 2005, 2015)).toBe('Navara 2005–2015')
    expect(modelLabel('Navara', '1997', '2005')).toBe('Navara 1997–2005')
  })
  it('top 10 by amount', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ name: `r${i}`, amount: i * 10, qty: 1 }))
    const t = top(rows)
    expect(t).toHaveLength(10)
    expect(t[0]?.name).toBe('r11')
  })
  it('CSV: BOM, «;», quoting', () => {
    const csv = toCsv(['Назва', 'Сума'], [['Фара; ліва "OEM"', 1200]])
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv).toBe('﻿Назва;Сума\r\n"Фара; ліва ""OEM""";1200\r\n')
  })
})

describe('access', () => {
  it('admin and manager only', async () => {
    const { canSeeAnalytics } = await import('./access')
    expect(canSeeAnalytics({ role: 'admin' })).toBe(true)
    expect(canSeeAnalytics({ role: 'manager' })).toBe(true)
    expect(canSeeAnalytics({ role: 'guest' })).toBe(false)
    expect(canSeeAnalytics(null)).toBe(false)
  })
})
