import { describe, expect, it } from 'vitest'

import { formatSku, nextSkuSeq } from '@/lib/rules/sku'

import {
  findSkuClashes,
  type LayoutBlock,
  planAboutDialogs,
  planSkuClashes,
  reissueBlocker,
  type SkuProduct,
} from './apply'

const prod = (id: number, sku: string, over: Partial<SkuProduct> = {}): SkuProduct => ({
  id,
  sku,
  previousSkus: [],
  lifecycle: 'draft',
  firstPublishedAt: null,
  keycrmOfferId: null,
  keycrmProductId: null,
  ...over,
})

// 17.12: three cards moved B2500 → FR98, the import then gave B2500-0001/0002 again.
const base = (): SkuProduct[] => [
  prod(1, 'FR98-0112', { lifecycle: 'legacy', previousSkus: ['5131153', 'B2500-0001'] }),
  prod(2, 'FR98-0113', { lifecycle: 'legacy', previousSkus: ['B2500-0003'] }),
  prod(3, 'FR98-0114', { lifecycle: 'legacy', previousSkus: ['B2500-0002'] }),
  prod(10, 'B2500-0001'),
  prod(11, 'B2500-0002'),
  prod(12, 'ND40-0001'),
]

const nextFree =
  (products: SkuProduct[]) =>
  (prefix: string, taken: string[]): string =>
    formatSku(
      prefix,
      nextSkuSeq(
        prefix,
        [...products.map((p) => p.sku), ...taken],
        [],
        products.flatMap((p) => p.previousSkus),
      ),
    )

describe('tails 17.12 — articles given again', () => {
  it('finds products whose article is another product’s old article', () => {
    const c = findSkuClashes(base())
    expect(c.map((x) => [x.product.sku, x.owners.map((o) => o.sku)])).toEqual([
      ['B2500-0001', ['FR98-0112']],
      ['B2500-0002', ['FR98-0114']],
    ])
  })

  it('an own old article is not a clash', () => {
    expect(findSkuClashes([prod(1, 'FR06-0001', { previousSkus: ['FR06-0001'] })])).toEqual([])
  })

  it('a never-published draft without KeyCRM gets the next free number, above old articles', () => {
    const p = base()
    const plan = planSkuClashes(findSkuClashes(p), nextFree(p))
    expect(plan.changes).toEqual([
      { id: 10, from: 'B2500-0001', to: 'B2500-0004' },
      { id: 11, from: 'B2500-0002', to: 'B2500-0005' },
    ])
    expect(plan.lines.every((l) => l.status === 'change')).toBe(true)
  })

  it('published, KeyCRM-linked or legacy products are only shown', () => {
    expect(reissueBlocker(prod(1, 'B2500-0001', { firstPublishedAt: '2026-12-17' }))).toBe(
      'was published',
    )
    expect(reissueBlocker(prod(1, 'B2500-0001', { keycrmOfferId: 800 }))).toBe('linked to KeyCRM')
    expect(reissueBlocker(prod(1, 'B2500-0001', { lifecycle: 'open' }))).toMatch(/not a draft/)
    expect(reissueBlocker(prod(1, 'B2500-0001'))).toBeNull()
    const p = base()
    p[3] = { ...p[3], lifecycle: 'awaiting_keycrm', firstPublishedAt: '2026-12-17' }
    const plan = planSkuClashes(findSkuClashes(p), nextFree(p))
    expect(plan.changes.map((c) => c.from)).toEqual(['B2500-0002'])
    expect(plan.lines.map((l) => l.status)).toEqual(['skipped', 'change'])
  })

  it('after the write — nothing to do (a repeated run changes nothing)', () => {
    const p = base()
    const plan = planSkuClashes(findSkuClashes(p), nextFree(p))
    const after = p.map((x) => {
      const ch = plan.changes.find((c) => c.id === x.id)
      return ch ? { ...x, sku: ch.to } : x // old article not kept (SKIP_PREVIOUS_SKU)
    })
    const again = planSkuClashes(findSkuClashes(after), nextFree(after))
    expect(again.changes).toEqual([])
    expect(again.lines.map((l) => l.status)).toEqual(['done'])
  })
})

describe('tails 17.12 — «Про компанію» cards open the service dialogs', () => {
  const layout = (a: unknown = null, b: unknown = null): LayoutBlock[] => [
    { blockType: 'heroAbout', id: 'h' },
    {
      blockType: 'whatElseWeDo',
      id: 'w',
      cards: [
        { id: 'c1', title: 'Ремонт у власному сервісі', openDialog: a },
        { id: 'c2', title: 'Викуповуємо авто на розбірку', openDialog: b },
      ],
    },
  ]

  it('sets the empty dialogs, keeping block and row ids', () => {
    const r = planAboutDialogs(layout())
    expect(r.lines.map((l) => l.status)).toEqual(['change', 'change'])
    const cards = r.layout![1].cards as { id: string; openDialog: string }[]
    expect(cards.map((c) => [c.id, c.openDialog])).toEqual([
      ['c1', 'sto'],
      ['c2', 'buyout'],
    ])
  })

  it('already set — nothing written; set by hand to another — left as is', () => {
    expect(planAboutDialogs(layout('sto', 'buyout')).layout).toBeNull()
    const r = planAboutDialogs(layout('fuel', null))
    expect(r.lines.map((l) => l.status)).toEqual(['skipped', 'change'])
    expect((r.layout![1].cards as { openDialog: unknown }[])[0].openDialog).toBe('fuel')
  })

  it('no block — skipped, nothing written', () => {
    const r = planAboutDialogs([{ blockType: 'heroAbout' }])
    expect(r.layout).toBeNull()
    expect(r.lines.every((l) => l.status === 'skipped')).toBe(true)
  })
})
