/**
 * «вручну» marks (STAGE_RU_1, owner 20.12): a person saving the product in the
 * ru locale who changes the name → `nameMode = manual`; changes conditionText or
 * specs → `attrsMode = manual`. Compared with the STORED ru value without
 * fallback (the form of an empty ru shows the uk value — saving it untouched is
 * not an edit).
 */

export type Localized = { uk?: string | null; ru?: string | null } | null | undefined

/** The product read with `locale: 'all'`, `fallbackLocale: false` — only what we compare. */
export type StoredAllLocales = {
  name?: Localized
  conditionText?: Localized
  specs?: { id?: string | null; label?: Localized; value?: Localized }[] | null
}

/** Incoming ru form data — only what we compare. */
export type RuFormData = {
  name?: unknown
  conditionText?: unknown
  specs?: unknown
}

const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/**
 * Is `next` a real edit of the ru value? Empty → no (Payload keeps/falls back);
 * equal to the stored ru → no; stored ru empty and `next` equal to uk → no (the
 * form showed the fallback).
 */
export function isRuEdit(next: unknown, stored: Localized): boolean {
  const n = s(next)
  if (!n) return false
  const ru = s(stored?.ru)
  if (n === ru) return false
  if (!ru && n === s(stored?.uk)) return false
  return true
}

export function detectManualRu(
  data: RuFormData,
  stored: StoredAllLocales,
): { name: boolean; attrs: boolean } {
  const name = 'name' in data && isRuEdit(data.name, stored.name)
  let attrs = 'conditionText' in data && isRuEdit(data.conditionText, stored.conditionText)
  if (!attrs && Array.isArray(data.specs)) {
    const byId = new Map((stored.specs ?? []).map((r) => [r.id ?? '', r]))
    for (const row of data.specs as { id?: unknown; label?: unknown; value?: unknown }[]) {
      const old = typeof row?.id === 'string' ? byId.get(row.id) : undefined
      if (isRuEdit(row?.label, old?.label) || isRuEdit(row?.value, old?.value)) {
        attrs = true
        break
      }
    }
  }
  return { name, attrs }
}
