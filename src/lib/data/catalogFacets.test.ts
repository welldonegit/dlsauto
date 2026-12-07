import { beforeEach, describe, expect, it, vi } from 'vitest'

// unstable_cache(fn) → fn (passthrough), so the cached reader runs directly.
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}))

const find = vi.fn()
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => ({ find }) }))

import { catalogFacetPass, getCatalog, hasVideoPhoto, toConditionFacets } from './index'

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
    expect(base.select).toEqual({ category: true, photos: true, conditionLabel: true })
    const media = find.mock.calls.filter((c) => c[0].collection === 'media')
    expect(media).toHaveLength(1)
    expect(res.categoryFacets).toEqual([{ slug: 'dvyguny', name: 'Двигуни', count: 3 }])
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
})
