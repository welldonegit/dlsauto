import type { LexRoot } from '@/components/ui/RichText'

/**
 * «Опис» helpers (owner 01.12). The section shows the product `description`
 * followed by the condition text — except when that text is merely a condition
 * label echoed into the field, which the chip already carries. Those labels are
 * suppressed (compared case- and whitespace-insensitively).
 */

const COND_LABEL_ONLY = new Set(['вживаний', 'б/в', 'б/у', 'новий'])

/** Returns the condition text to render, or null when empty or a bare label. */
export function condTextToShow(text?: string | null): string | null {
  if (!text) return null
  const key = text.replace(/\s+/g, '').toLowerCase()
  return COND_LABEL_ONLY.has(key) ? null : text
}

/** True when a Lexical document carries at least one block node. */
export function hasRichText(content?: LexRoot): boolean {
  return (content?.root?.children?.length ?? 0) > 0
}
