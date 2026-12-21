import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'

/**
 * Ukrainian plural forms for "деталь" (PROJECT_CONTEXT §3: 1 деталь, 2–4 деталі,
 * 5+ деталей). Generalized so other nouns can reuse the three-form picker.
 */
export function pluralUk(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few
  return many
}

/**
 * Russian plural forms (STAGE_RU_4): 1 деталь, 2–4 детали, 5+ деталей; 11–14 —
 * always «many». Same rule as Ukrainian today, kept separate so either language
 * can change on its own.
 */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

/** Three forms of a noun from the dictionary (`plural.*`): [one, few, many]. */
export type PluralForms = readonly string[]

/** The word for `n` in the locale's plural rule. */
export function pluralWord(locale: Locale, n: number, forms: PluralForms): string {
  const pick = locale === 'ru' ? pluralRu : pluralUk
  return pick(n, forms[0] ?? '', forms[1] ?? '', forms[2] ?? '')
}

/** "деталь / деталі / деталей" — the count word used on model and category cards. */
export function partsWord(n: number, locale: Locale = 'uk'): string {
  return pluralWord(locale, n, getDictionary(locale).plural.parts)
}

/** "85 деталей" — count plus its word. */
export function partsLabel(n: number, locale: Locale = 'uk'): string {
  return `${n} ${partsWord(n, locale)}`
}
