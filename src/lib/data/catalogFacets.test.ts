import { beforeEach, describe, expect, it, vi } from 'vitest'

// unstable_cache(fn) → fn (passthrough), so the cached reader runs directly.
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}))

const find = vi.fn()
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => ({ find }) }))

import {
  catalogFacetPass,
  facetValues,
  getCatalog,
  hasVideoPhoto,
  sideOfPosition,
  toConditionFacets,
} from './index'

/**
 * Catalog facets (render fix A2, 06.12). The base pass reads ids only (depth 0)
 * instead of populating every photo; «є відео» comes from one query of the video
 * media ids. These lock in that the counts and the video set are the same as the
 * old populated pass (`hasVideoPhoto` over `mimeType`).
 */
describe('catalogFacetPass', () => {
  const docs = [
    { id: 1, category: 10, photos: [100, 101] },
    { id: 2, category: 10, photos: [102, 900] }, // 900 = video
    { id: 3, category: { id: 11 }, photos: [] },
    { id: 4, category: null, photos: null },
    { id: 5, category: 11, photos: [{ id: 901 }] }, // populated shape also accepted
  ]

  it('counts products per category and finds the ones with a video', () => {
    const { facetMap, videoIds } = catalogFacetPass(docs, new Set([900, 901]))
    expect([...facetMap]).toEqual([
      [10, 2],
      [11, 2],
    ])
    expect(videoIds).toEqual([2, 5])
  })

  it('agrees with hasVideoPhoto on the populated photos', () => {
    const mime: Record<number, string> = { 100: 'image/jpeg', 101: 'image/jpeg', 102: 'image/webp' }
    const videos = new Set([900, 901])
    const populated = docs.map((d) => ({
      id: d.id,
      photos: (d.photos ?? []).map((ph) => {
        const id = typeof ph === 'object' ? ph.id : ph
        return { mimeType: videos.has(id) ? 'video/mp4' : mime[id] }
      }),
    }))
    const old = populated.filter((d) => hasVideoPhoto(d.photos)).map((d) => d.id)
    expect(catalogFacetPass(docs, videos).videoIds).toEqual(old)
  })

  it('no videos → empty set', () => {
    expect(catalogFacetPass(docs, new Set()).videoIds).toEqual([])
  })
})

/**
 * «Стан» facet (owner 07.12): each facet counts over every OTHER filter — «Стан»
 * over the category + video selection, the category facet over the «Стан»
 * selection.
 */
describe('catalogFacetPass — «Стан»', () => {
  const docs = [
    { id: 1, category: 10, photos: [], conditionLabel: 'used' },
    { id: 2, category: 10, photos: [900], conditionLabel: 'used' },
    { id: 3, category: 10, photos: [], conditionLabel: 'new' },
    { id: 4, category: 11, photos: [], conditionLabel: 'used_defects' },
    { id: 5, category: 11, photos: [900], conditionLabel: null },
  ]
  const video = new Set([900])

  it('counts every condition when nothing narrows', () => {
    const { conditionCounts } = catalogFacetPass(docs, video)
    expect(toConditionFacets(conditionCounts)).toEqual([
      { value: 'new', count: 1 },
      { value: 'used', count: 2 },
      { value: 'used_defects', count: 1 },
    ])
  })

  it('narrows «Стан» by the selected categories and video, not by itself', () => {
    const byCat = catalogFacetPass(docs, video, {
      categoryIds: new Set([10]),
      conditions: ['new'],
    })
    expect([...byCat.conditionCounts]).toEqual([
      ['used', 2],
      ['new', 1],
    ])
    const byVideo = catalogFacetPass(docs, video, { video: true })
    expect([...byVideo.conditionCounts]).toEqual([['used', 1]])
  })

  it('narrows the category facet and the video set by «Стан»', () => {
    const { facetMap, videoIds } = catalogFacetPass(docs, video, { conditions: ['used'] })
    expect([...facetMap]).toEqual([[10, 2]])
    expect(videoIds).toEqual([2])
  })
})

/**
 * Walk batch 7: «Сторона» lists only values with products — counted over every
 * other filter but itself; the category counts follow «З відео перевірки» like
 * the other filters. («Гарантія» was removed 14.12 — 14 days on every part.)
 */
describe('catalogFacetPass — «Сторона», video in category counts', () => {
  const docs = [
    {
      id: 1,
      category: 10,
      photos: [900],
      conditionLabel: 'used',
      position: 'front-left',
    },
    {
      id: 2,
      category: 10,
      photos: [],
      conditionLabel: 'used',
      position: 'rear-right',
    },
    { id: 3, category: 11, photos: [], conditionLabel: 'new', position: 'front' },
    {
      id: 4,
      category: 11,
      photos: [900],
      conditionLabel: 'new',
      position: 'left',
    },
  ]
  const video = new Set([900])

  it('maps positions to sides', () => {
    expect(sideOfPosition('front-left')).toBe('left')
    expect(sideOfPosition('rear-right')).toBe('right')
    expect(sideOfPosition('right')).toBe('right')
    expect(sideOfPosition('front')).toBeNull()
    expect(sideOfPosition(null)).toBeNull()
  })

  it('lists side values that have products; no warranty counts', () => {
    const r = catalogFacetPass(docs, video)
    expect(facetValues(r.sideCounts).sort()).toEqual(['left', 'right'])
    expect('warrantyCounts' in r).toBe(false)
  })

  it('each facet skips only its own filter', () => {
    const r = catalogFacetPass(docs, video, { conditions: ['new'] })
    // «Стан» itself is not narrowed by «Стан».
    expect([...r.conditionCounts].sort()).toEqual([
      ['new', 2],
      ['used', 2],
    ])
    // «Сторона» is: among the new parts only #4 has a side.
    expect(facetValues(r.sideCounts)).toEqual(['left'])
    expect([...r.facetMap]).toEqual([[11, 2]])
    const bySide = catalogFacetPass(docs, video, { sides: ['left'] })
    expect(facetValues(bySide.sideCounts).sort()).toEqual(['left', 'right'])
    expect([...bySide.conditionCounts].sort()).toEqual([
      ['new', 1],
      ['used', 1],
    ])
    expect(bySide.videoIds).toEqual([1, 4])
  })

  it('narrows side by the selected categories and video', () => {
    const byCat = catalogFacetPass(docs, video, { categoryIds: new Set([11]) })
    expect(facetValues(byCat.sideCounts)).toEqual(['left'])
    const byVideo = catalogFacetPass(docs, video, { video: true })
    expect(facetValues(byVideo.sideCounts)).toEqual(['left'])
  })

  it('counts categories with «З відео перевірки» on', () => {
    expect([...catalogFacetPass(docs, video).facetMap]).toEqual([
      [10, 2],
      [11, 2],
    ])
    expect([...catalogFacetPass(docs, video, { video: true }).facetMap]).toEqual([
      [10, 1],
      [11, 1],
    ])
    // Video and another filter together.
    expect([
      ...catalogFacetPass(docs, video, { video: true, conditions: ['new'] }).facetMap,
    ]).toEqual([[11, 1]])
  })
})

describe('getCatalog — base pass', () => {
  beforeEach(() => {
    find.mockReset()
  })

  it('reads the base set at depth 0 and the video media in one query', async () => {
    find.mockImplementation(async (args: { collection: string; depth?: number }) => {
      if (args.collection === 'media')
        return {
          docs: [
            { id: 900, mimeType: 'video/mp4' },
            { id: 950, mimeType: 'application/x-video/odd' }, // `like` hit, not a video/*
          ],
        }
      if (args.collection === 'categories')
        return { docs: [{ id: 10, slug: 'dvyguny', name: 'Двигуни' }] }
      if (args.depth === 0)
        return {
          docs: [
            { id: 1, category: 10, photos: [100] },
            { id: 2, category: 10, photos: [950] },
            { id: 3, category: 10, photos: [900] },
          ],
        }
      return { docs: [], totalDocs: 0 }
    })
    const res = await getCatalog({ sort: 'cheap', video: true, locale: 'uk' })

    const base = find.mock.calls.find((c) => c[0].collection === 'products' && c[0].depth === 0)![0]
    expect(base.select).toEqual({
      category: true,
      photos: true,
      conditionLabel: true,
      position: true,
    })
    const media = find.mock.calls.filter((c) => c[0].collection === 'media')
    expect(media).toHaveLength(1)
    // «З відео перевірки» is on → the category counts only the product with a video (batch 7).
    expect(res.categoryFacets).toEqual([{ slug: 'dvyguny', name: 'Двигуни', count: 1 }])
    expect(res.hasVideo).toBe(true)
    // The listing is restricted to the one product whose photo is a real video/*.
    const list = find.mock.calls.find((c) => c[0].collection === 'products' && c[0].depth === 1)![0]
    expect(JSON.stringify(list.where)).toContain('{"id":{"in":[3]}}')
  })

  it('leaves «Стан» off the facet pass but filters the listing by it', async () => {
    find.mockImplementation(async (args: { collection: string; depth?: number }) => {
      if (args.collection === 'media') return { docs: [] }
      if (args.collection === 'categories')
        return { docs: [{ id: 10, slug: 'dvyguny', name: 'Двигуни' }] }
      if (args.depth === 0)
        return {
          docs: [
            { id: 1, category: 10, photos: [], conditionLabel: 'used' },
            { id: 2, category: 10, photos: [], conditionLabel: 'new' },
          ],
        }
      return { docs: [], totalDocs: 0 }
    })
    const res = await getCatalog({ sort: 'cheap', conditions: ['new'], locale: 'uk' })
    const base = find.mock.calls.find((c) => c[0].collection === 'products' && c[0].depth === 0)![0]
    expect(JSON.stringify(base.where)).not.toContain('conditionLabel')
    const list = find.mock.calls.find((c) => c[0].collection === 'products' && c[0].depth === 1)![0]
    expect(JSON.stringify(list.where)).toContain('{"conditionLabel":{"in":["new"]}}')
    expect(res.conditionFacets).toEqual([
      { value: 'new', count: 1 },
      { value: 'used', count: 1 },
    ])
    expect(res.categoryFacets).toEqual([{ slug: 'dvyguny', name: 'Двигуни', count: 1 }])
  })

  it('leaves «Сторона» off the facet pass but filters the listing by it; no warranty filter', async () => {
    find.mockImplementation(async (args: { collection: string; depth?: number }) => {
      if (args.collection === 'media') return { docs: [] }
      if (args.collection === 'categories')
        return { docs: [{ id: 10, slug: 'dvyguny', name: 'Двигуни' }] }
      if (args.depth === 0)
        return {
          docs: [
            { id: 1, category: 10, photos: [], position: 'left' },
            { id: 2, category: 10, photos: [], position: 'right' },
          ],
        }
      return { docs: [], totalDocs: 0 }
    })
    const res = await getCatalog({ sort: 'cheap', sides: ['right'], locale: 'uk' })
    const base = find.mock.calls.find((c) => c[0].collection === 'products' && c[0].depth === 0)![0]
    expect(JSON.stringify(base.where)).not.toContain('position')
    const list = find.mock.calls.find((c) => c[0].collection === 'products' && c[0].depth === 1)![0]
    expect(JSON.stringify(list.where)).toContain('"position":{"in":')
    // «Гарантія» is gone (14.12): no warranty clause anywhere, no warranty facet.
    for (const c of find.mock.calls)
      expect(JSON.stringify(c[0].where ?? {})).not.toContain('warrantyDays')
    expect('warrantyValues' in res).toBe(false)
    expect(res.sideValues).toEqual(['left', 'right'])
    expect(res.categoryFacets).toEqual([{ slug: 'dvyguny', name: 'Двигуни', count: 1 }])
  })
})
