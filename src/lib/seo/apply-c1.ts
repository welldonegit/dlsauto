import { SEO_DEFAULTS, SEO_DEFAULTS_BEFORE_C1, type SeoTemplateKey } from './templates'

/**
 * Plan for `pnpm apply:seo-c1` (SEO C1, owner 15.12): the product description
 * templates in the `seo` global move from the pre-C1 text to the new default
 * (sku in the first sentence, name when there is no model). Only a field that
 * still holds the exact old text — or is empty — is changed; a hand-edited one
 * is skipped with a line. Both locales: ru holds a copy of uk today.
 */
export type SeoC1Line = {
  locale: string
  key: SeoTemplateKey
  status: 'change' | 'done' | 'skipped'
  text: string
}

export const SEO_C1_KEYS = ['productDescription', 'productSoldDescription'] as const

export function planSeoC1(
  current: Record<string, Partial<Record<SeoTemplateKey, string | null>>>,
): { lines: SeoC1Line[]; updates: Record<string, Partial<Record<SeoTemplateKey, string>>> } {
  const lines: SeoC1Line[] = []
  const updates: Record<string, Partial<Record<SeoTemplateKey, string>>> = {}
  for (const [locale, doc] of Object.entries(current)) {
    for (const key of SEO_C1_KEYS) {
      const cur = (doc[key] ?? '').trim()
      const after = SEO_DEFAULTS[key]
      const before = SEO_DEFAULTS_BEFORE_C1[key]
      if (cur === after) {
        lines.push({ locale, key, status: 'done', text: 'already the new template' })
      } else if (cur === '' || cur === before) {
        lines.push({ locale, key, status: 'change', text: `«${cur || '(empty)'}» → «${after}»` })
        updates[locale] = { ...updates[locale], [key]: after }
      } else {
        lines.push({ locale, key, status: 'skipped', text: `edited by hand, left as is: «${cur}»` })
      }
    }
  }
  return { lines, updates }
}
