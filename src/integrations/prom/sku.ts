/**
 * Temporary SKU assignment for the Prom import (Р59). The client hasn't sent
 * real article numbers yet, so:
 *   sku = Код_товару  — when it is unique across the whole export AND contains
 *                        only safe chars [A-Za-z0-9._-];
 *   sku = PROM-<promId> — otherwise (duplicate code, special chars, or blank).
 * The old Код_товару is always kept for search (searchKeywords). The mapping
 * promId → old code → sku → reason is written to a CSV in private/ so all
 * article numbers can be swapped in one pass once the client replies.
 */
export type SkuResult = {
  sku: string
  generated: boolean
  /** Basis for the sku-map CSV. */
  reason: 'kod_unique' | 'kod_duplicate' | 'kod_invalid' | 'kod_blank'
}

const SAFE_SKU = /^[A-Za-z0-9._-]+$/

export function resolveSku(kod: string, promId: string, kodCounts: Map<string, number>): SkuResult {
  const code = (kod ?? '').trim()
  const gen = `PROM-${promId}`
  if (!code) return { sku: gen, generated: true, reason: 'kod_blank' }
  if (!SAFE_SKU.test(code)) return { sku: gen, generated: true, reason: 'kod_invalid' }
  if ((kodCounts.get(code) ?? 0) > 1) return { sku: gen, generated: true, reason: 'kod_duplicate' }
  return { sku: code, generated: false, reason: 'kod_unique' }
}

/** Count occurrences of each non-blank Код_товару across the export. */
export function countCodes(codes: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const c of codes) {
    const code = (c ?? '').trim()
    if (code) counts.set(code, (counts.get(code) ?? 0) + 1)
  }
  return counts
}
