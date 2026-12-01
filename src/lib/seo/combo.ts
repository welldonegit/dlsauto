/**
 * «Part type + model» landing-page state by in-stock product count (Stage 8c).
 * One threshold, one place:
 *   • ≥ COMBO_INDEX_MIN → indexed (self-canonical, in the sitemap);
 *   • 1..COMBO_INDEX_MIN-1 → opens but noindex, not in the sitemap;
 *   • 0 → temporary redirect to the model page (the combo may refill).
 * Pure + unit-tested; the route, sitemap and check:seo all read it.
 */
export const COMBO_INDEX_MIN = 3

export type ComboState = 'index' | 'noindex' | 'redirect'

export function comboState(count: number): ComboState {
  if (count <= 0) return 'redirect'
  if (count >= COMBO_INDEX_MIN) return 'index'
  return 'noindex'
}
