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
