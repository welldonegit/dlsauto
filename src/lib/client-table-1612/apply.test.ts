import { describe, expect, it } from 'vitest'

import type { ModelLite } from '@/integrations/prom/model'

import { nextFreeSku, planCard, promStatus, type SiteCard, type TableCard } from './apply'

const MODELS: ModelLite[] = [
  { brand: 'Ford', name: 'Ranger', slug: 'ranger-1998', from: 1998, to: 2006, twin: 'b2500-1998' },
  { brand: 'Mazda', name: 'B2500', slug: 'b2500-1998', from: 1998, to: 2006, twin: 'ranger-1998' },
  { brand: 'Toyota', name: 'Hilux', slug: 'hilux-vii-2005', from: 2005, to: 2015 },
  { brand: 'Toyota', name: 'Prado 90', slug: 'prado-90-1996', from: 1996, to: 2002 },
]

const card = (o: Partial<SiteCard> = {}): SiteCard => ({
  sku: 'B2500-0002',
  status: 'hidden',
  needsReview: true,
  reasons: ['model'],
  model: 'b2500-1998',
  alsoFits: ['ranger-1998'],
  price: 24000,
  specValues: [],
  oem: [],
  previousSkus: [],
  keycrmOfferId: null,
  sideMissing: false,
  ...o,
})
const table = (o: Partial<TableCard> = {}): TableCard => ({
  sku: 'B2500-0002',
  row: 'КПП:27',
  model: 'ranger-1998',
  price: 24000,
  specs: [{ key: 'drive', label: 'Привід', value: '4WD' }],
  oem: ['4496218'],
  prom: { id: '1', avail: '+', qty: '1' },
  ...o,
})
const ctx = (newSku: string | null = 'FR98-0115') => ({ models: MODELS, newSku })

/** Apply a patch the way the base would store it (for the repeated run). */
function applied(c: SiteCard, p: NonNullable<ReturnType<typeof planCard>['patch']>): SiteCard {
  return {
    ...c,
    sku: p.sku ?? c.sku,
    previousSkus: p.previousSkus ?? c.previousSkus,
    model: p.model ?? c.model,
    alsoFits: p.alsoFits ?? c.alsoFits,
    price: p.price ?? c.price,
    specValues: p.specValues ?? c.specValues,
    oem: p.oem ?? c.oem,
    reasons: p.reviewReasons ?? c.reasons,
    needsReview: p.needsReview ?? c.needsReview,
    status: p.status ?? c.status,
  }
}

describe('nextFreeSku — the next number at the end of the prefix', () => {
  it('above the current articles and the ones given to import rows', () => {
    expect(nextFreeSku('FR98', ['FR98-0001', 'FR98-0114', 'FR06-0500'], [])).toBe('FR98-0115')
    expect(nextFreeSku('FR98', ['FR98-0114'], ['FR98-0120'])).toBe('FR98-0121')
    expect(nextFreeSku('LTR20', [], [])).toBe('LTR20-0001')
  })
})

describe('planCard', () => {
  it('model change: new article, old one → previousSkus, twin kept in alsoFits, card opened', () => {
    const p = planCard(card({ previousSkus: ['PROM-1'] }), table(), ctx())
    expect(p.patch).toEqual({
      model: 'ranger-1998',
      sku: 'FR98-0115',
      previousSkus: ['PROM-1', 'B2500-0002'],
      alsoFits: ['b2500-1998'],
      specValues: [{ id: null, key: 'drive', label: 'Привід', value: '4WD' }],
      oem: [{ id: null, number: '4496218' }],
      reviewReasons: [],
      needsReview: false,
      status: 'in_stock',
    })
    expect(p.opens).toBe(true)
  })

  it('old model not a twin → not kept in alsoFits', () => {
    const p = planCard(
      card({ sku: 'PRD90-0001', model: 'prado-90-1996', alsoFits: ['hilux-vii-2005'] }),
      table({ model: 'hilux-vii-2005' }),
      ctx('HLX05-0043'),
    )
    expect(p.patch?.alsoFits).toEqual([])
    expect(p.patch?.sku).toBe('HLX05-0043')
  })

  it('KeyCRM-linked card whose article would change — not touched', () => {
    const p = planCard(card({ keycrmOfferId: 7 }), table(), ctx())
    expect(p.patch).toBeNull()
    expect(p.lines[0].status).toBe('skip')
    expect(p.staysHidden).toMatch(/KeyCRM/)
  })

  it('price: only for price_from; filled values are never overwritten', () => {
    const p = planCard(
      card({
        reasons: ['price_from'],
        model: 'ranger-1998',
        alsoFits: [],
        price: 5999,
        specValues: [{ id: 'a', key: 'drive', label: 'Привід', value: '2WD' }],
        oem: [{ id: 'o', number: '1111' }],
      }),
      table({ price: 6000 }),
      ctx(null),
    )
    expect(p.patch).toEqual({
      price: 6000,
      reviewReasons: [],
      needsReview: false,
      status: 'in_stock',
    })
    expect(p.lines.filter((l) => l.status === 'keep').map((l) => l.text)).toEqual([
      '«Привід»: card «2WD», table «4WD» — not changed',
      'OEM: card 1111, table 4496218 — not changed',
    ])
    const q = planCard(
      card({
        reasons: [],
        status: 'in_stock',
        needsReview: false,
        model: 'ranger-1998',
        alsoFits: [],
        price: 5999,
      }),
      table({ price: 6000, specs: [], oem: [] }),
      ctx(null),
    )
    expect(q.patch).toBeNull()
  })

  it('removes only the reasons the table closes; others keep the card hidden', () => {
    const p = planCard(card({ reasons: ['model', 'markup'] }), table(), ctx())
    expect(p.patch?.reviewReasons).toEqual(['markup'])
    expect(p.patch?.needsReview).toBe(true)
    expect(p.patch?.status).toBeUndefined()
    expect(p.opens).toBe(false)
    expect(p.staysHidden).toBe('reasons left: markup')
  })

  it('a side the type needs is missing → reasons kept, stays hidden', () => {
    const p = planCard(card({ sideMissing: true }), table(), ctx())
    expect(p.patch?.reviewReasons).toBeUndefined()
    expect(p.patch?.status).toBeUndefined()
    expect(p.staysHidden).toMatch(/side/)
  })

  it('status by the Prom rule (Р58): «−» → sold; not in the export → stays hidden', () => {
    expect(
      planCard(card(), table({ prom: { id: '1', avail: '-', qty: '' } }), ctx()).patch?.status,
    ).toBe('sold')
    expect(promStatus({ id: '1', avail: '3', qty: '' })).toBeNull()
    const p = planCard(card(), table({ prom: null }), ctx())
    expect(p.opens).toBe(false)
    expect(p.patch?.reviewReasons).toBeUndefined()
  })

  it('a repeated run plans nothing', () => {
    const c = card()
    const first = planCard(c, table(), ctx())
    const again = planCard(applied(c, first.patch!), table(), ctx(null))
    expect(again.patch).toBeNull()
    expect(again.opens).toBe(false)
  })
})
