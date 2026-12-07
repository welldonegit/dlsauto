/**
 * Where the home first-screen picker («Підбір за авто» → «Знайти деталь») leads
 * (owner 07.12):
 * - a part typed + a car → the search results for that part, narrowed by the
 *   explicit Авто filter (`brand`, and `model` = that exact generation's slug,
 *   not every model with the same name); the words and the car show as
 *   removable chips on /search;
 * - a part typed + only a brand → the same with the brand filter;
 * - no part → the brand / model page, with no extra `?q=`.
 * No brand → null (the button is disabled).
 */
export function pickerHref(p: {
  prefix: string
  brand?: string | null
  model?: string | null
  query?: string | null
}): string | null {
  if (!p.brand) return null
  const q = (p.query ?? '').trim()
  if (q) {
    const params = new URLSearchParams({ q, brand: p.brand })
    if (p.model) params.set('model', p.model)
    return `${p.prefix}/search?${params.toString()}`
  }
  return `${p.prefix}/brand/${p.brand}${p.model ? `/${p.model}` : ''}`
}
