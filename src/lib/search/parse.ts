import { normalizeOem } from '@/lib/rules/oem'

/**
 * Query parser (DEV_CONTEXT §7; STAGE_4 А5, export `DLSSearch` `parseQuery`).
 * Splits a free-text query into brand / model, category, a part number, and the
 * leftover words — the data for the parse chips on the results page. Data-driven
 * (real brands/models/part-type aliases/categories + Р15 synonyms), not the demo
 * regexes. Pure: takes a {@link SearchRef} so it is unit-testable without a DB.
 *
 * Order: synonyms → number → model (brand+model) or brand → category (part-type
 * alias / category name) → remaining words. A matched brand/model/number is
 * removed from the words; a category-triggering word is kept (it still helps the
 * full-text match, as in the export).
 */
export type SearchRef = {
  synonyms: { term: string; replacement: string }[]
  brands: { slug: string; name: string }[]
  models: { slug: string; name: string; brandSlug: string; brandName: string; aliases: string[] }[]
  /** part-type names + aliases mapped to their category (Р7). */
  partTypes: { names: string[]; categorySlug: string }[]
  categories: { slug: string; name: string }[]
}

export type ParsedQuery = {
  brandSlug?: string
  brandName?: string
  modelSlug?: string // representative generation (chip label, Авто select)
  modelSlugs?: string[] // all generations sharing the matched name (ambiguous «Navara» → d40 + d22)
  modelName?: string
  categorySlug?: string
  categoryName?: string
  /** leftover meaningful words → full-text terms + word chips. */
  words: string[]
  /** a token that looks like a part number (OEM / cross / SKU). */
  numberRaw?: string
  numberNorm?: string
}

const WORD_SPLIT = /[\s,;]+/

/** A token is a part number: letter+digit (≥4 chars) or all-digits (≥5, or a 4-digit non-year). */
export function isNumberToken(t: string): boolean {
  if (!/\d/.test(t)) return false
  const hasLetter = /[a-z]/i.test(t)
  if (hasLetter) {
    return t.length >= 4 && /^[a-z0-9][a-z0-9/.\-]*$/i.test(t) && t.replace(/\D/g, '').length >= 2
  }
  const clean = t.replace(/[.\-/]/g, '')
  if (!/^\d+$/.test(clean)) return false
  if (clean.length >= 5) return true
  if (clean.length === 4) {
    const y = Number(clean)
    return !(y >= 1950 && y <= 2035) // exclude plausible model years
  }
  return false
}

/**
 * The whole query is one part number (article / OEM) and nothing else — the
 * same test the search page uses to redirect straight to an exact match.
 */
export function isPureNumberQuery(p: ParsedQuery): boolean {
  return !!p.numberNorm && p.words.length === 0 && !p.brandSlug && !p.modelSlug
}

/** Replace whole-word synonym terms (case-insensitive) before any other parsing (Р15). */
export function applySynonyms(query: string, synonyms: SearchRef['synonyms']): string {
  let out = query
  for (const { term, replacement } of synonyms) {
    if (!term) continue
    const re = new RegExp(`(^|[\\s,;])(${escapeRe(term)})(?=$|[\\s,;])`, 'gi')
    out = out.replace(re, (_m, pre) => `${pre}${replacement}`)
  }
  return out
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Does `haystack` contain `needle` as a whole (case-insensitive) word run? */
function hasWord(haystack: string, needle: string): boolean {
  if (!needle) return false
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(needle)}($|[^\\p{L}\\p{N}])`, 'iu')
  return re.test(haystack)
}

export function parseQuery(rawQuery: string, ref: SearchRef): ParsedQuery {
  const query = applySynonyms(rawQuery.trim(), ref.synonyms)
  const result: ParsedQuery = { words: [] }
  let working = query

  // 1. Model (longest name/alias first), else brand. Done BEFORE number detection
  // so a model name with digits (L200, BT-50) is not mistaken for a part number.
  const modelCandidates = ref.models
    .flatMap((m) => [m.name, ...m.aliases].map((n) => ({ needle: n, model: m })))
    .filter((c) => c.needle)
    .sort((a, b) => b.needle.length - a.needle.length)
  for (const c of modelCandidates) {
    if (hasWord(working, c.needle)) {
      // A model name can repeat across generations (two «Navara»); match all of
      // them so a generation-less query lists parts for every generation.
      const same = ref.models.filter(
        (m) => m.name === c.model.name && m.brandSlug === c.model.brandSlug,
      )
      result.modelSlug = c.model.slug
      result.modelSlugs = same.length ? same.map((m) => m.slug) : [c.model.slug]
      result.modelName = c.model.name
      result.brandSlug = c.model.brandSlug
      result.brandName = c.model.brandName
      working = replaceWord(working, c.needle)
      break
    }
  }
  if (!result.brandSlug) {
    const brand = [...ref.brands]
      .sort((a, b) => b.name.length - a.name.length)
      .find((b) => hasWord(working, b.name))
    if (brand) {
      result.brandSlug = brand.slug
      result.brandName = brand.name
      working = replaceWord(working, brand.name)
    }
  }

  // 2. Number — first number-like token among what's left.
  const numTok = working.split(WORD_SPLIT).filter(Boolean).find(isNumberToken)
  if (numTok) {
    result.numberRaw = numTok
    result.numberNorm = normalizeOem(numTok)
    working = working.replace(numTok, ' ')
  }

  // 3. Remaining words.
  const words = working.split(WORD_SPLIT).filter((w) => w.length > 1)

  // 4. Category from a part-type name/alias or a category name among the words.
  const lowerWords = words.map((w) => w.toLowerCase())
  outer: for (const pt of ref.partTypes) {
    for (const name of pt.names) {
      const n = name.toLowerCase()
      if (lowerWords.some((w) => w === n || (n.length >= 4 && w.startsWith(n.slice(0, 4))))) {
        const cat = ref.categories.find((c) => c.slug === pt.categorySlug)
        if (cat) {
          result.categorySlug = cat.slug
          result.categoryName = cat.name
          break outer
        }
      }
    }
  }
  if (!result.categorySlug) {
    const cat = ref.categories.find((c) => lowerWords.includes(c.name.toLowerCase()))
    if (cat) {
      result.categorySlug = cat.slug
      result.categoryName = cat.name
    }
  }

  result.words = words
  return result
}

function replaceWord(haystack: string, needle: string): string {
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(needle)}($|[^\\p{L}\\p{N}])`, 'giu')
  return haystack.replace(re, (_m, a, b) => `${a} ${b}`)
}
