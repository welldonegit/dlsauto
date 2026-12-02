import { describe, expect, it } from 'vitest'

import { facetCountBySlug, railCategoryCount, railIsScoped, type RailCategory } from './railCounts'

// The category tree carries GLOBAL per-category totals; the filter facets carry
// the counts scoped to the current brand/model. On a brand/model page the rail
// must show the scoped (filter) numbers, not the global ones (owner 02.12).
const tree: RailCategory[] = [
  { slug: 'engine', partsCount: 120 }, // global
  { slug: 'optics', partsCount: 80 },
  { slug: 'body', partsCount: 50 },
  { slug: 'interior', partsCount: 10 },
]
// What the Nissan filter sidebar shows (scoped) — getCatalog categoryFacets.
const nissanFacets = [
  { slug: 'engine', name: 'Двигун', count: 7 },
  { slug: 'optics', name: 'Оптика', count: 3 },
  { slug: 'body', name: 'Кузов', count: 0 },
  { slug: 'interior', name: 'Салон', count: 2 },
]

describe('railCategoryCount — rail numbers equal the filter facets on scoped pages', () => {
  it('scoped page: every category rail count equals its filter facet count', () => {
    const bySlug = facetCountBySlug(nissanFacets)
    for (const f of nissanFacets) {
      const cat = tree.find((c) => c.slug === f.slug)!
      // the rail number === the number shown in the filter for the same category
      expect(railCategoryCount(true, cat, bySlug)).toBe(f.count)
    }
  })

  it('scoped page ignores the global tree total', () => {
    const bySlug = facetCountBySlug(nissanFacets)
    // engine is 120 globally but 7 within Nissan — the rail must show 7, not 120
    expect(railCategoryCount(true, tree[0], bySlug)).toBe(7)
    expect(railCategoryCount(true, tree[0], bySlug)).not.toBe(120)
  })

  it('plain catalog (no scope): rail keeps the global tree total', () => {
    const bySlug = facetCountBySlug(nissanFacets)
    expect(railCategoryCount(false, tree[0], bySlug)).toBe(120)
    expect(railCategoryCount(false, tree[1], bySlug)).toBe(80)
  })

  it('scoped category missing from the facets counts as 0', () => {
    const bySlug = facetCountBySlug(nissanFacets)
    expect(railCategoryCount(true, { slug: 'glass', partsCount: 9 }, bySlug)).toBe(0)
    expect(railCategoryCount(true, { slug: null, partsCount: 9 }, bySlug)).toBe(0)
  })
})

describe('railIsScoped — when the rail switches to filter (scoped) counts', () => {
  it('brand/model page is always scoped', () => {
    expect(railIsScoped({ hasScope: true })).toBe(true)
  })

  it('/catalog narrowed by the «моє авто» cookie (brand+model resolved) is scoped', () => {
    expect(railIsScoped({ hasScope: false, brand: 'nissan', model: 'navara-d40' })).toBe(true)
  })

  it('/catalog narrowed by an explicit Авто filter is scoped', () => {
    expect(railIsScoped({ hasScope: false, brand: 'nissan' })).toBe(true)
    expect(railIsScoped({ hasScope: false, model: 'navara-d40' })).toBe(true)
  })

  it('plain /catalog with no car/brand/model keeps the global tree totals', () => {
    expect(railIsScoped({ hasScope: false })).toBe(false)
    expect(railIsScoped({ hasScope: false, brand: null, model: undefined })).toBe(false)
  })

  it('on a car-prefiltered catalog the rail count then equals the filter facet', () => {
    // scoped flag → railCategoryCount reads the (scoped) facet the filter also shows
    const bySlug = facetCountBySlug(nissanFacets)
    const scoped = railIsScoped({ hasScope: false, brand: 'nissan', model: 'navara-d40' })
    for (const f of nissanFacets) {
      expect(railCategoryCount(scoped, { slug: f.slug, partsCount: 999 }, bySlug)).toBe(f.count)
    }
  })
})
