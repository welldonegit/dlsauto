import { describe, expect, it } from 'vitest'

import { planItem, type OpenPatch, type SiteCard } from './apply'

const CLEAR = ['markup', 'model'] as const

const card = (o: Partial<SiteCard> = {}): SiteCard => ({
  sku: 'UNI-0001',
  name: 'Фара ліва',
  status: 'hidden',
  lifecycle: 'legacy',
  needsReview: true,
  reasons: ['model'],
  quantity: 1,
  keycrmOfferId: 812,
  model: null,
  sideMissing: false,
  ...o,
})
const ctx = (modelMatches = 1) => ({ clearReasons: CLEAR, modelMatches })

/** Apply a patch the way the base would store it (for the repeated run). */
function applied(c: SiteCard, p: OpenPatch): SiteCard {
  return {
    ...c,
    model: p.model ?? c.model,
    reasons: p.reviewReasons,
    needsReview: p.needsReview,
    status: p.status,
  }
}

describe('planItem — opens a checked hidden card', () => {
  it('opens: reasons cleared, needsReview off, in_stock, model kept', () => {
    const p = planItem(
      card({ sku: 'FR06-0052', model: 'FR06', reasons: ['markup', 'model'] }),
      { sku: 'FR06-0052' },
      ctx(),
    )
    expect(p.kind).toBe('open')
    expect(p.patch).toEqual({ reviewReasons: [], needsReview: false, status: 'in_stock' })
    expect(p.lines).toContain('review reasons cleared: markup, model')
  })

  it('changes the model, never the article', () => {
    const p = planItem(card(), { sku: 'UNI-0001', model: 'LTR20' }, ctx())
    expect(p.kind).toBe('open')
    expect(p.patch).toEqual({
      model: 'LTR20',
      reviewReasons: [],
      needsReview: false,
      status: 'in_stock',
    })
    expect(p.patch).not.toHaveProperty('sku')
    expect(p.patch).not.toHaveProperty('previousSkus')
    expect(p.patch).not.toHaveProperty('alsoFits')
    expect(p.sku).toBe('UNI-0001')
    expect(p.lines).toContain('model — → LTR20')
  })

  it('a repeated run plans nothing', () => {
    const c = card({ sku: 'L296-0034', model: 'L296' })
    const first = planItem(c, { sku: 'L296-0034', model: 'LTR20' }, ctx())
    const again = planItem(applied(c, first.patch!), { sku: 'L296-0034', model: 'LTR20' }, ctx())
    expect(again.kind).toBe('unchanged')
    expect(again.patch).toBeNull()
    expect(again.lines[0]).toMatch(/без змін/)
  })

  it('warns when the side is missing, still plans the open', () => {
    const p = planItem(card({ sideMissing: true }), { sku: 'UNI-0001' }, ctx())
    expect(p.kind).toBe('open')
    expect(p.lines.some((l) => l.startsWith('warning:'))).toBe(true)
  })
})

describe('planItem — every refusal leaves the card untouched', () => {
  const refused = (c: SiteCard | null, model?: string, matches = 1) => {
    const p = planItem(c, { sku: 'UNI-0001', model }, ctx(matches))
    expect(p.kind).toBe('refused')
    expect(p.patch).toBeNull()
    return p.lines[0]
  }

  it('no card with the exact sku', () => {
    expect(refused(null)).toMatch(/no card/)
  })
  it('not hidden', () => {
    expect(refused(card({ status: 'sold' }))).toMatch(/status is sold/)
  })
  it('open but with another model than asked', () => {
    expect(
      refused(card({ status: 'in_stock', needsReview: false, reasons: [], model: 'XT30' }), 'L296'),
    ).toMatch(/status is in_stock/)
  })
  it('lifecycle not legacy', () => {
    expect(refused(card({ lifecycle: 'draft' }))).toMatch(/lifecycle is draft/)
  })
  it('needsReview off', () => {
    expect(refused(card({ needsReview: false }))).toMatch(/needsReview is off/)
  })
  it('a reason outside clearReasons', () => {
    expect(refused(card({ reasons: ['model', 'price_from'] }))).toMatch(
      /not allowed to clear: price_from/,
    )
  })
  it('quantity 0', () => {
    expect(refused(card({ quantity: 0 }))).toMatch(/quantity is 0/)
  })
  it('not linked to KeyCRM', () => {
    expect(refused(card({ keycrmOfferId: null }))).toMatch(/not linked to KeyCRM/)
  })
  it('no model with the prefix', () => {
    expect(refused(card(), 'LTR20', 0)).toMatch(/no model with skuPrefix LTR20/)
  })
  it('several models with the prefix', () => {
    expect(refused(card(), 'LTR20', 2)).toMatch(/2 models with skuPrefix LTR20/)
  })
})
