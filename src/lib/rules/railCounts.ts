/**
 * Category-rail counts on the catalog views.
 *
 * On the plain catalog the rail shows the global per-category total (from the
 * category tree). On a brand or model page the owner expects the rail number to
 * equal the filter's category facet for that same brand/model — same scope, same
 * IN_STOCK_WHERE (owner 02.12). getCatalog already computes the category facets
 * scoped to the current brand/model, so on a scoped page the rail reuses those
 * facet counts instead of the global tree count, and the two can never diverge.
 */

export type RailCategory = { slug?: string | null; partsCount: number }

/**
 * The car (brand / model) that narrows a catalog view — only what the address
 * says (owner 07.12): the brand/model page path, else the explicit Авто filter
 * (`?brand=` / `?model=`). The selected car («моє авто», cookie) is not an
 * input: following any plain link shows everything.
 */
export function catalogCarFilter(p: {
  scope?: { brandSlug: string; modelSlug?: string | null } | null
  brand?: string | null
  model?: string | null
}): { brand?: string; model?: string } {
  if (p.scope) return { brand: p.scope.brandSlug, model: p.scope.modelSlug || undefined }
  return { brand: p.brand || undefined, model: p.model || undefined }
}

/**
 * Whether the category rail should show the scoped facet counts instead of the
 * global tree totals. True on a brand/model page (`hasScope`) and also on the
 * plain /catalog once an explicit Авто filter narrows it to a brand or model
 * (owner 02.12). The selected car (cookie) never narrows (owner 07.12). When
 * nothing narrows the listing the rail keeps the global totals.
 */
export function railIsScoped(p: {
  hasScope: boolean
  brand?: string | null
  model?: string | null
}): boolean {
  return p.hasScope || !!p.brand || !!p.model
}

/** Map category slug → scoped facet count, from getCatalog's categoryFacets. */
export function facetCountBySlug(
  facets: readonly { slug: string; count: number }[],
): Map<string, number> {
  return new Map(facets.map((f) => [f.slug, f.count]))
}

/** The count to render under a category card: the scoped facet count on a
 * brand/model page, the global tree total on the plain catalog. */
export function railCategoryCount(
  scoped: boolean,
  category: RailCategory,
  bySlug: ReadonlyMap<string, number>,
): number {
  if (!scoped) return category.partsCount
  if (!category.slug) return 0
  return bySlug.get(category.slug) ?? 0
}
