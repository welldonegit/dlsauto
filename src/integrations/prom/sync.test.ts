import { describe, expect, it } from 'vitest'

import {
  guardReasons,
  matchNewListings,
  planExisting,
  planMissing,
  promPictureId,
  type MatchCandidate,
  type SiteProduct,
} from './sync'

const site = (over: Partial<SiteProduct> = {}): SiteProduct => ({
  id: 1,
  sku: 'FR06-0001',
  promId: '100',
  status: 'in_stock',
  quantity: 1,
  inReserve: 0,
  price: 1000,
  keycrmOfferId: null,
  ...over,
})
const row = (
  over: Partial<{
    price: number
    priceFrom: boolean
    currency: string
    avail: string
    qty: string
  }> = {},
) => ({
  price: 1000,
  priceFrom: false,
  currency: 'UAH',
  avail: '+',
  qty: '1',
  ...over,
})

describe('prom:sync — existing product (step 2)', () => {
  it('same data → no change', () => {
    expect(planExisting(site(), row()).change).toBeNull()
  })

  it('takes the Prom price', () => {
    expect(planExisting(site(), row({ price: 1200 })).change?.price).toEqual({
      from: 1000,
      to: 1200,
    })
  })

  it('with prices from KeyCRM the Prom price is only reported (Р92)', () => {
    const plan = planExisting(site(), row({ price: 1200 }), { priceFromKeycrm: true })
    expect(plan.change).toBeNull()
    expect(plan.priceDrift).toEqual({ prom: 1200, site: 1000 })
    expect(planExisting(site(), row(), { priceFromKeycrm: true }).priceDrift).toBeUndefined()
  })

  it('price «від», non-UAH or empty is not taken', () => {
    expect(planExisting(site(), row({ price: 1200, priceFrom: true }))).toEqual({
      change: null,
      notes: ['price_from'],
    })
    expect(planExisting(site(), row({ price: 50, currency: 'USD' })).notes).toContain('currency')
    expect(planExisting(site(), row({ price: 0 })).notes).toContain('price_zero')
  })

  it('«−» → sold, quantity kept (Р58)', () => {
    const p = planExisting(site({ quantity: 1 }), row({ avail: '-', qty: '' }))
    expect(p.change?.status).toEqual({ from: 'in_stock', to: 'sold' })
    expect(p.change?.quantity).toBeUndefined()
  })

  it('«+» / «!» on a sold product → in stock with the Prom quantity (Р57)', () => {
    const p = planExisting(site({ status: 'sold', quantity: 0 }), row({ avail: '!', qty: '3' }))
    expect(p.change?.status).toEqual({ from: 'sold', to: 'in_stock' })
    expect(p.change?.quantity).toEqual({ from: 0, to: 3 })
  })

  it('blank / 0 quantity → 1 (Р57)', () => {
    expect(planExisting(site({ quantity: 4 }), row({ qty: '' })).change?.quantity).toEqual({
      from: 4,
      to: 1,
    })
    expect(planExisting(site({ quantity: 1 }), row({ qty: '0' })).change).toBeNull()
  })

  it('a number in availability (under order) → in stock, no review reason, noted', () => {
    const p = planExisting(site({ status: 'sold' }), row({ avail: '2' }))
    expect(p.change?.status).toEqual({ from: 'sold', to: 'in_stock' })
    expect(p.notes).toContain('on_order')
  })

  it('hidden stays hidden; price and quantity still follow Prom', () => {
    const p = planExisting(site({ status: 'hidden', quantity: 1 }), row({ avail: '-', price: 900 }))
    expect(p.change?.status).toBeUndefined()
    expect(p.change?.price).toEqual({ from: 1000, to: 900 })
    expect(p.notes).toContain('hidden')
    expect(planExisting(site({ status: 'hidden' }), row({ qty: '2' })).change?.quantity).toEqual({
      from: 1,
      to: 2,
    })
  })

  it('a part held by a site order keeps quantity and status', () => {
    const p = planExisting(site({ quantity: 0, inReserve: 1 }), row({ qty: '1', price: 1100 }))
    expect(p.change).toEqual({
      id: 1,
      sku: 'FR06-0001',
      promId: '100',
      price: { from: 1000, to: 1100 },
    })
    expect(p.notes).toContain('reserve')
  })
})

describe('prom:sync — linked with KeyCRM (step 3)', () => {
  it('only the price changes', () => {
    const p = planExisting(
      site({ keycrmOfferId: 7, quantity: 0 }),
      row({ avail: '+', qty: '5', price: 1500 }),
    )
    expect(p.change).toEqual({
      id: 1,
      sku: 'FR06-0001',
      promId: '100',
      price: { from: 1000, to: 1500 },
    })
    expect(p.notes).toContain('keycrm')
    expect(planExisting(site({ keycrmOfferId: 7 }), row({ avail: '-' })).change).toBeNull()
  })
})

describe('prom:sync — gone from the export (step 4)', () => {
  it('in stock → sold', () => {
    expect(planMissing(site()).change?.status).toEqual({ from: 'in_stock', to: 'sold' })
  })
  it('already sold → nothing; hidden, KeyCRM, reserved → kept', () => {
    expect(planMissing(site({ status: 'sold' })).change).toBeNull()
    expect(planMissing(site({ status: 'hidden' })).notes).toEqual(['hidden'])
    expect(planMissing(site({ keycrmOfferId: 3 })).notes).toEqual(['keycrm'])
    expect(planMissing(site({ inReserve: 1 })).notes).toEqual(['reserve'])
  })
})

describe('prom:sync — new listings against products without promId (step 6)', () => {
  it('picture id from a Prom URL and from a saved file name', () => {
    expect(promPictureId('https://images.prom.ua/7914667319_nasos-toplivnyj-vysokogo.jpg')).toBe(
      '7914667319',
    )
    expect(
      promPictureId(
        'Паливна Система/WL93A /7914679544_w1280_h1280_photo_4_2026_11_23_10_04_31.webp',
      ),
    ).toBe('7914679544')
    expect(promPictureId('photo_1.jpg')).toBeNull()
  })

  const cand = (over: Partial<MatchCandidate>): MatchCandidate => ({
    id: 10,
    sku: 'SY05-0001',
    name: 'ПНВТ',
    lifecycle: 'open',
    pictureIds: [],
    codes: [],
    ...over,
  })

  it('one open product, photos both ways → link', () => {
    const m = matchNewListings(
      [
        { promId: 'A', name: 'a', pictureIds: ['1', '2', '3'], codes: [] },
        { promId: 'B', name: 'b', pictureIds: ['9'], codes: [] },
      ],
      [cand({ id: 10, pictureIds: ['1', '2', '3', '9'] })],
    )
    expect(m.get('A')).toEqual({
      kind: 'link',
      productId: 10,
      sku: 'SY05-0001',
      by: 'photo',
      shared: 3,
    })
    // B shares one photo with the product A took — not linked, held back.
    expect(m.get('B')?.kind).toBe('unclear')
  })

  it('a draft → neither created nor changed', () => {
    const m = matchNewListings(
      [{ promId: 'A', name: 'a', pictureIds: ['1'], codes: [] }],
      [cand({ lifecycle: 'draft', pictureIds: ['1'] })],
    )
    expect(m.get('A')).toEqual({
      kind: 'draft',
      products: [{ id: 10, sku: 'SY05-0001', by: 'photo' }],
    })
  })

  it('two products tie on photos, or the product is not open → unclear', () => {
    const tie = matchNewListings(
      [{ promId: 'A', name: 'a', pictureIds: ['1', '2'], codes: [] }],
      [cand({ id: 10, pictureIds: ['1'] }), cand({ id: 11, sku: 'X-0002', pictureIds: ['2'] })],
    )
    expect(tie.get('A')?.kind).toBe('unclear')
    const awaiting = matchNewListings(
      [{ promId: 'A', name: 'a', pictureIds: ['1'], codes: [] }],
      [cand({ lifecycle: 'awaiting_keycrm', pictureIds: ['1'] })],
    )
    expect(awaiting.get('A')?.kind).toBe('unclear')
  })

  it('by code: the one open product without photos → link (leading zeros lost in Excel)', () => {
    const m = matchNewListings(
      [{ promId: 'A', name: 'a', pictureIds: ['5'], codes: ['445010125'] }],
      [cand({ id: 11, codes: ['0 445 010 125'] })],
    )
    expect(m.get('A')).toEqual({
      kind: 'link',
      productId: 11,
      sku: 'SY05-0001',
      by: 'code',
      shared: 0,
    })
  })

  it('by code: a draft, two candidates, own photos or two listings → held, never linked', () => {
    const draft = matchNewListings(
      [{ promId: 'A', name: 'a', pictureIds: ['5'], codes: ['445010125'] }],
      [
        cand({ id: 10, lifecycle: 'draft', codes: ['0445010125'] }),
        cand({ id: 11, codes: ['0 445 010 125'] }),
      ],
    )
    expect(draft.get('A')).toEqual({
      kind: 'draft',
      products: [
        { id: 10, sku: 'SY05-0001', by: 'code' },
        { id: 11, sku: 'SY05-0001', by: 'code' },
      ],
    })
    const ownPhotos = matchNewListings(
      [{ promId: 'A', name: 'a', pictureIds: ['5'], codes: ['2210030090'] }],
      [cand({ id: 11, pictureIds: ['8'], codes: ['2210030090'] })],
    )
    expect(ownPhotos.get('A')?.kind).toBe('unclear')
    const twoListings = matchNewListings(
      [
        { promId: 'A', name: 'a', pictureIds: [], codes: ['2210030090'] },
        { promId: 'B', name: 'b', pictureIds: [], codes: ['2210030090'] },
      ],
      [cand({ id: 11, codes: ['2210030090'] })],
    )
    expect(twoListings.get('A')?.kind).toBe('unclear')
    expect(twoListings.get('B')?.kind).toBe('unclear')
  })

  it('nothing in common → create', () => {
    const m = matchNewListings(
      [{ promId: 'A', name: 'a', pictureIds: ['7'], codes: ['566r7002cd'] }],
      [cand({ pictureIds: ['1'], codes: ['0445010125'] })],
    )
    expect(m.get('A')).toEqual({ kind: 'create' })
  })
})

describe('prom:sync — guards (step 7)', () => {
  it('quiet run passes', () => {
    expect(guardReasons({ newListings: 60, gone: 60, priceChanges: 100, compared: 300 })).toEqual(
      [],
    )
  })
  it('> 60 new, > 60 gone, prices on more than a third → refused', () => {
    const r = guardReasons({ newListings: 61, gone: 61, priceChanges: 101, compared: 300 })
    expect(r).toHaveLength(3)
  })
})
