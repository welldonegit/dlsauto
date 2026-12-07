/**
 * «Стан» filter group on the catalog views (owner 07.12).
 *
 * The group lists only the condition values that have products in the current
 * results (counted like the other facets: every filter except «Стан» itself,
 * `getCatalog`/`getSearchResults` → `conditionFacets`). With fewer than two such
 * values there is nothing to choose between, so the group is hidden — unless a
 * value is active in the URL: an active value stays listed (and removable) even
 * when it has no products, and keeps the group on screen.
 */
export function conditionOptions<O extends { value: string }>(
  all: readonly O[],
  withProducts: readonly string[],
  active: readonly string[],
): O[] {
  const has = new Set(withProducts)
  const on = new Set(active)
  const withCount = all.filter((o) => has.has(o.value))
  if (withCount.length < 2 && !all.some((o) => on.has(o.value))) return []
  return all.filter((o) => has.has(o.value) || on.has(o.value))
}
