/**
 * Normalize a city/warehouse autocomplete query so that case, surrounding and
 * repeated whitespace, and apostrophe-glyph variants never split the results
 * (owner 02.12). "дніпро" / "ДНІПРО" / " Дніпро " all collapse to one form, and
 * "Кам'янське" matches whichever apostrophe the visitor typed. The same value is
 * used both as the cache key and as the string sent to the carrier, so the cache
 * key and the outgoing query can never disagree.
 */
export function normalizeShippingQuery(query: string): string {
  return (
    query
      .normalize('NFC')
      // ' (U+2019) ' (U+2018) ʼ (U+02BC) ` (U+0060) ´ (U+00B4) → straight '
      .replace(/[‘’ʼ`´]/g, "'")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ')
  )
}

/** Autocomplete starts from this many typed characters (owner 08.12). */
export const MIN_CITY_QUERY = 3

/** Prefix match on a settlement name, insensitive to case/whitespace/apostrophes. */
export function cityNameStartsWith(name: string, query: string): boolean {
  const q = normalizeShippingQuery(query)
  return !!q && normalizeShippingQuery(name).startsWith(q)
}

/**
 * Warehouse filter (owner 08.12): a number query («12», «№12», «№ 12») matches
 * the branch number exactly — not 120 or a house number 12; otherwise every
 * word of the query is a case-insensitive part of the description (type,
 * number, address) — «набережна 3» finds «вул. Набережна, 3».
 */
export function warehouseMatches(
  w: { name: string; number?: string | null },
  query: string,
): boolean {
  const q = normalizeShippingQuery(query)
  if (!q) return true
  const num = /^(?:№|n|no\.?)?\s*(\d+)$/.exec(q)?.[1]
  if (num) {
    if (w.number != null && String(w.number).trim() !== '') return String(w.number).trim() === num
    return new RegExp(`№\\s*${num}(?!\\d)`).test(w.name)
  }
  const name = normalizeShippingQuery(w.name)
  return q.split(/[\s,]+/).every((word) => !word || name.includes(word))
}

/** Pure: the points of one kind, order kept. */
export function warehousesOfKind<T extends { postomat?: boolean }>(
  list: readonly T[],
  kind: 'branch' | 'postomat',
): T[] {
  return list.filter((w) => (kind === 'postomat' ? w.postomat === true : w.postomat !== true))
}
