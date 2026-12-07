import { describe, expect, it } from 'vitest'

import {
  autoFillOrder,
  vehicleTabItems,
  type VehicleTabModel,
  type VehicleTabPinned,
} from './vehicleTabs'

type It = { id: number }
const it_ = (id: number): It => ({ id })
const ids = (xs: { items: It[] }) => xs.items.map((x) => x.id)

const model = (id: number, auto: number[], inStock = auto.length): VehicleTabModel<It> => ({
  id,
  inStock,
  auto: auto.map(it_),
})
const pin = (id: number, modelId: number | null): VehicleTabPinned<It> => ({
  item: it_(id),
  modelId,
})

describe('vehicleTabItems', () => {
  it('without pins: the automatic fill up to limit, as before', () => {
    const r = vehicleTabItems({
      models: [model(1, [11, 12, 13]), model(2, [21])],
      pinnedIds: [],
      pinned: [],
      limit: 2,
    })
    expect(r.map((t) => [t.modelId, ids(t)])).toEqual([
      [1, [11, 12]],
      [2, [21]],
    ])
  })

  it('puts a pinned part into the tab of its own model, pins first in field order', () => {
    const r = vehicleTabItems({
      models: [model(1, [11, 12, 13, 14]), model(2, [21, 22])],
      pinnedIds: [103, 22, 101],
      pinned: [pin(101, 1), pin(22, 2), pin(103, 1)],
      limit: 4,
    })
    expect(ids(r[0])).toEqual([103, 101, 11, 12])
    expect(ids(r[1])).toEqual([22, 21])
  })

  it('fills without repeats when a pinned part is also an automatic candidate', () => {
    const r = vehicleTabItems({
      models: [model(1, [11, 12, 13])],
      pinnedIds: [12],
      pinned: [pin(12, 1)],
      limit: 3,
    })
    expect(ids(r[0])).toEqual([12, 11, 13])
  })

  it('shows only the first `limit` pins when a tab has more', () => {
    const r = vehicleTabItems({
      models: [model(1, [11, 12])],
      pinnedIds: [101, 102, 103],
      pinned: [pin(101, 1), pin(102, 1), pin(103, 1)],
      limit: 2,
    })
    expect(ids(r[0])).toEqual([101, 102])
  })

  it('skips a pinned part that is not in stock (absent from `pinned`), fill takes its place', () => {
    const r = vehicleTabItems({
      models: [model(1, [11, 12, 13])],
      pinnedIds: [101, 102],
      pinned: [pin(102, 1)], // 101 sold / reserved / hidden
      limit: 3,
    })
    expect(ids(r[0])).toEqual([102, 11, 12])
  })

  it('does not show a pinned part of a model outside the block (other body type / unpublished)', () => {
    const r = vehicleTabItems({
      models: [model(1, [11])],
      pinnedIds: [901, 902],
      pinned: [pin(901, 9), pin(902, null)],
      limit: 3,
    })
    expect(r.flatMap(ids)).toEqual([11])
  })

  it('reports the in-stock count of the model, not the number of items shown', () => {
    const r = vehicleTabItems({
      models: [model(1, [11, 12, 13], 40)],
      pinnedIds: [],
      pinned: [],
      limit: 2,
    })
    expect([r[0].inStock, r[0].items.length]).toEqual([40, 2])
  })

  it('a model with no in-stock parts is not a tab', () => {
    const r = vehicleTabItems({
      models: [model(1, [], 0), model(2, [21])],
      pinnedIds: [],
      pinned: [],
      limit: 3,
    })
    expect(r.map((t) => t.modelId)).toEqual([2])
  })

  it('ignores a repeated id in the pinned field', () => {
    const r = vehicleTabItems({
      models: [model(1, [11])],
      pinnedIds: [101, 101],
      pinned: [pin(101, 1)],
      limit: 3,
    })
    expect(ids(r[0])).toEqual([101, 11])
  })
})

describe('autoFillOrder', () => {
  type P = { sku: string; photo: boolean; at: string }
  const p = (sku: string, photo: boolean, at: string): P => ({ sku, photo, at })
  const order = (xs: P[]) =>
    autoFillOrder(
      xs,
      (x) => x.photo,
      (x) => x.at,
    ).map((x) => x.sku)

  it('puts parts without photos last, each group newest first', () => {
    expect(
      order([
        p('noPhotoNew', false, '2026-12-05T00:00:00.000Z'),
        p('photoOld', true, '2026-01-01T00:00:00.000Z'),
        p('noPhotoOld', false, '2026-02-01T00:00:00.000Z'),
        p('photoNew', true, '2026-11-01T00:00:00.000Z'),
      ]),
    ).toEqual(['photoNew', 'photoOld', 'noPhotoNew', 'noPhotoOld'])
  })

  it('keeps input order for equal keys', () => {
    const at = '2026-01-01T00:00:00.000Z'
    expect(order([p('a', true, at), p('b', true, at)])).toEqual(['a', 'b'])
  })

  it('does not touch pins: a pinned part without photo still leads its tab', () => {
    const r = vehicleTabItems({
      models: [{ id: 1, inStock: 2, auto: [it_(11)] }],
      pinnedIds: [12], // 12 has no photo — pins are placed as given
      pinned: [pin(12, 1)],
      limit: 2,
    })
    expect(ids(r[0])).toEqual([12, 11])
  })
})
