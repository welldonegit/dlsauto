import { describe, expect, it } from 'vitest'

import {
  catalogCarFilter,
  facetCountBySlug,
  railCategoryHref,
  railCategoryCount,
  railIsScoped,
  type RailCategory,
} from './railCounts'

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

  it('/catalog narrowed by an explicit Авто filter (brand+model in the URL) is scoped', () => {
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

  it('on a catalog with an explicit Авто filter the rail count then equals the filter facet', () => {
    // scoped flag → railCategoryCount reads the (scoped) facet the filter also shows
    const bySlug = facetCountBySlug(nissanFacets)
    const car = catalogCarFilter({ brand: 'nissan', model: 'navara-d40' })
    const scoped = railIsScoped({ hasScope: false, ...car })
    for (const f of nissanFacets) {
      expect(railCategoryCount(scoped, { slug: f.slug, partsCount: 999 }, bySlug)).toBe(f.count)
    }
  })
})

/**
 * Owner 07.12: the selected car («моє авто», cookie) no longer narrows the
 * catalog by itself — only the address does (brand/model page, explicit Авто
 * filter). A plain link (footer, mega-menu, category, crumbs) shows everything.
 */
describe('catalogCarFilter — only the address narrows', () => {
  it('a plain /catalog or category link is not narrowed, so the rail keeps global totals', () => {
    const car = catalogCarFilter({ scope: null })
    expect(car).toEqual({ brand: undefined, model: undefined })
    expect(railIsScoped({ hasScope: false, ...car })).toBe(false)
    expect(catalogCarFilter({ brand: '', model: '' })).toEqual({
      brand: undefined,
      model: undefined,
    })
  })
  it('the explicit Авто filter in the URL narrows', () => {
    expect(catalogCarFilter({ brand: 'nissan', model: 'navara-d40' })).toEqual({
      brand: 'nissan',
      model: 'navara-d40',
    })
    expect(catalogCarFilter({ brand: 'nissan' })).toEqual({ brand: 'nissan', model: undefined })
  })
  it('a brand/model page path wins over the query', () => {
    expect(
      catalogCarFilter({
        scope: { brandSlug: 'ford', modelSlug: 'ranger-2006' },
        brand: 'nissan',
        model: 'navara-d40',
      }),
    ).toEqual({ brand: 'ford', model: 'ranger-2006' })
    expect(catalogCarFilter({ scope: { brandSlug: 'ford' }, model: 'navara-d40' })).toEqual({
      brand: 'ford',
      model: undefined,
    })
  })
})

describe('railCategoryHref — root /catalog card link carries the Авто filter (owner 18.12)', () => {
  it('no filter → plain category link', () => {
    expect(railCategoryHref('', 'dvyguny', {})).toBe('/catalog/dvyguny')
    expect(railCategoryHref('/ru', 'dvyguny', { brand: '', model: null })).toBe(
      '/ru/catalog/dvyguny',
    )
  })
  it('brand / brand + model from the address go along', () => {
    expect(railCategoryHref('', 'dvyguny', { brand: 'ford' })).toBe('/catalog/dvyguny?brand=ford')
    expect(railCategoryHref('/ru', 'dvyguny', { brand: 'ford', model: 'ranger-1998' })).toBe(
      '/ru/catalog/dvyguny?brand=ford&model=ranger-1998',
    )
  })
})
