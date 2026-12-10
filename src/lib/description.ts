import type { LexRoot } from '@/components/ui/RichText'

/**
 * «Опис» helpers. The section shows the auto paragraph (built from the product
 * data, see `auto-description.ts`), then the condition text, then — only when the
 * product opts in — the manual `description` (owner 03.12).
 *
 * The condition text is suppressed when it carries no real information: empty, a
 * bare «б/в»-style label, «Без зауважень»/«Без замечаний» (owner 09.12: alone in
 * «Опис» it reads as an empty section; the Prom import fills it as the default),
 * or a verbatim echo of the product's «Стан» value (the chip already shows that).
 * Compared case- and whitespace-insensitively, a trailing dot ignored. Any other
 * text is shown.
 */

const BARE_LABELS = new Set(['б/в', 'б/у', 'вживаний', 'беззауважень', 'беззамечаний'])

const normKey = (s: string): string => s.replace(/\s+/g, '').toLowerCase()

/**
 * Returns the condition text to render, or null when empty / a bare label
 * (incl. «Без зауважень») / the same as the «Стан» label. `conditionLabel` is the displayed Стан value
 * (e.g. «Б/в, перевірений»).
 */
export function condTextToShow(
  text?: string | null,
  conditionLabel?: string | null,
): string | null {
  if (!text) return null
  const key = normKey(text)
  if (key === '') return null
  if (BARE_LABELS.has(key.replace(/\.+$/, ''))) return null
  if (conditionLabel && key === normKey(conditionLabel)) return null
  return text
}

/**
 * Whether the manual `description` is shown: only when the product's
 * `showDescription` flag is on (default true; off for Prom imports) AND the
 * field has content. The Prom text stays in the DB and in search regardless.
 */
export function showManualDescription(
  showDescription: boolean | null | undefined,
  hasContent: boolean,
): boolean {
  return showDescription !== false && hasContent
}

/** True when a Lexical document carries at least one block node. */
export function hasRichText(content?: LexRoot): boolean {
  return (content?.root?.children?.length ?? 0) > 0
}
