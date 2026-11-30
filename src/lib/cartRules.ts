/**
 * Pure cart / checkout math (prompt §А, §Б). Kept framework-free so the UI
 * (CartHost, Checkout) and the unit tests share one implementation: minimum
 * order gate + progress bar, quantity clamp (parts are single units; qty > 1
 * only when available > 1, Р19), order subtotal, and the default pickup point
 * (where most of the order's parts are, ADR 004).
 */

export type PricedLine = { price: number; qty: number }

/** Clamp a requested quantity to 1..maxQty (maxQty < 1 is treated as 1). */
export function clampQty(qty: number, maxQty: number): number {
  return Math.max(1, Math.min(Math.round(qty), Math.max(1, Math.floor(maxQty))))
}

/** Sum of price × qty over the given lines. */
export function subtotal(lines: PricedLine[]): number {
  return lines.reduce((s, l) => s + l.price * l.qty, 0)
}

/** Checkout is open only when the order is non-empty and meets the minimum (500 ₴). */
export function minOrderReached(total: number, minOrder: number): boolean {
  return total > 0 && total >= minOrder
}

/** Amount still needed to reach the minimum order (0 once reached). */
export function amountLeft(total: number, minOrder: number): number {
  return Math.max(0, minOrder - total)
}

/** Progress-bar fill toward the minimum, 0..100. */
export function progressPct(total: number, minOrder: number): number {
  if (minOrder <= 0) return 100
  return Math.min(100, (total / minOrder) * 100)
}

/**
 * Default pickup point: the one holding the most parts of the order (ADR 004 —
 * the order is never split). Ties resolve to the earlier key in `keys` (stable,
 * so the default never flickers). `keys` is the ordered list of point ids.
 */
export function pickupMajority(counts: Record<string, number>, keys: string[]): string | null {
  if (!keys.length) return null
  return keys.reduce((best, k) => ((counts[k] ?? 0) > (counts[best] ?? 0) ? k : best), keys[0])
}
