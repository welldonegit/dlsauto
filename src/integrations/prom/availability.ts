/**
 * Prom availability & quantity → product status (Р57, Р58, Р40).
 *   «+», «!» → in_stock
 *   «−»      → sold (page stays for SEO, Р39)
 *   digit    → in_stock, but on-order N days → review ('on_order')
 * Quantity is taken as-is from Prom (Р57); blank / 0 → 1.
 */
export type AvailabilityResult = {
  status: 'in_stock' | 'sold' | 'hidden'
  quantity: number
  reasons: string[]
}

export function resolveAvailability(prom: string, qtyRaw: string): AvailabilityResult {
  const p = (prom ?? '').trim()
  const qty = parseQuantity(qtyRaw)
  if (p === '-' || p === '−') return { status: 'sold', quantity: qty, reasons: [] }
  if (p === '+' || p === '!') return { status: 'in_stock', quantity: qty, reasons: [] }
  // A bare number in the availability column means "under order N days" (Р40).
  if (/^\d+$/.test(p)) return { status: 'in_stock', quantity: qty, reasons: ['on_order'] }
  // Unknown marker — be conservative: in stock but flagged.
  return { status: 'in_stock', quantity: qty, reasons: ['on_order'] }
}

/** Quantity as on Prom (Р57); blank, non-numeric or 0 → 1. */
export function parseQuantity(raw: string): number {
  const n = Math.floor(Number((raw ?? '').toString().trim().replace(',', '.')))
  return Number.isFinite(n) && n > 0 ? n : 1
}
