import { createHash } from 'node:crypto'

import { normalizeTerm } from './normalize'

/**
 * uk → ru by the «Словник перекладу» (STAGE_RU_1, owner 20.12). Swaps only words
 * and phrases of the published dictionary, longest match first; Latin, digits,
 * codes, punctuation and spaces stay as they are, so the order and the make-up
 * of the text never change. Case follows the source (фара / Фара / ФАРА).
 * Cyrillic words with no entry are kept and reported as «не перекладено»;
 * tokens with digits or Latin never are.
 */

export type DictRow = {
  term?: string | null
  replacement?: string | null
  published?: boolean | null
}

export type CompiledDict = {
  map: Map<string, string>
  /** Longest term, in words — how far a phrase match looks ahead. */
  maxWords: number
  /** Hash of the published pairs — part of every product stamp. */
  hash: string
}

/** Only rows with a translation AND published take part. */
export function compileDict(rows: DictRow[]): CompiledDict {
  const map = new Map<string, string>()
  for (const r of rows) {
    if (!r.published) continue
    const term = normalizeTerm(r.term ?? '')
    const rep = (r.replacement ?? '').trim().replace(/\s+/g, ' ')
    if (!term || !rep) continue
    map.set(term, rep)
  }
  let maxWords = 1
  for (const k of map.keys()) maxWords = Math.max(maxWords, k.split(' ').length)
  const pairs = [...map.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const hash = sha(pairs.map(([k, v]) => k + '\t' + v).join('\n'))
  return { map, maxWords, hash }
}

export function sha(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 16)
}

// A word: letters/digits, inner apostrophes and hyphens kept («з'єднання»,
// «BT-50», «06-12»); a one-letter pair with a slash is one word too («б/в» →
// «б/у»). Everything between words is a separator, kept verbatim.
const WORD =
  /(?<![\p{L}\p{N}])\p{L}\/\p{L}(?![\p{L}\p{N}])|[\p{L}\p{N}]+(?:['’ʼ`-][\p{L}\p{N}]+)*/gu
const CYRILLIC_WORD = /^[\p{Script=Cyrillic}'’ʼ`/-]+$/u
const WHITESPACE = /^\s+$/

type Token = { word: boolean; text: string }

function tokenize(text: string): Token[] {
  const out: Token[] = []
  let last = 0
  for (const m of text.matchAll(WORD)) {
    const at = m.index ?? 0
    if (at > last) out.push({ word: false, text: text.slice(last, at) })
    out.push({ word: true, text: m[0] })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ word: false, text: text.slice(last) })
  return out
}

export function isCyrillicWord(w: string): boolean {
  return CYRILLIC_WORD.test(w) && /\p{Script=Cyrillic}/u.test(w)
}

/** The replacement in the case of the source: UPPER, Title or as written. */
export function applyCase(source: string, replacement: string): string {
  const letters = source.replace(/[^\p{L}]/gu, '')
  const upper = letters.toLocaleUpperCase('uk')
  const lower = letters.toLocaleLowerCase('uk')
  if (letters.length > 1 && letters === upper && letters !== lower) {
    return replacement.toLocaleUpperCase('ru')
  }
  const first = letters.charAt(0)
  if (first && first === first.toLocaleUpperCase('uk') && first !== first.toLocaleLowerCase('uk')) {
    return replacement.charAt(0).toLocaleUpperCase('ru') + replacement.slice(1)
  }
  return replacement
}

export type Translation = {
  text: string
  /** Normalized Cyrillic words with no published translation, no repeats. */
  missing: string[]
  /** Dictionary terms that matched (normalized keys), no repeats. */
  used: string[]
}

export function translate(text: string | null | undefined, dict: CompiledDict): Translation {
  if (!text) return { text: text ?? '', missing: [], used: [] }
  const tokens = tokenize(text)
  const missing = new Set<string>()
  const used = new Set<string>()
  let out = ''
  let i = 0
  while (i < tokens.length) {
    const t = tokens[i]
    if (!t.word || !isCyrillicWord(t.text)) {
      out += t.text
      i++
      continue
    }
    // Collect up to maxWords Cyrillic words joined by whitespace only.
    const idx: number[] = [i]
    let j = i
    while (idx.length < dict.maxWords) {
      const sep = tokens[j + 1]
      const next = tokens[j + 2]
      if (!sep || sep.word || !WHITESPACE.test(sep.text)) break
      if (!next || !next.word || !isCyrillicWord(next.text)) break
      j += 2
      idx.push(j)
    }
    let matched = false
    for (let n = idx.length; n >= 1; n--) {
      const words = idx.slice(0, n).map((k) => tokens[k].text)
      const key = normalizeTerm(words.join(' '))
      const rep = dict.map.get(key)
      if (rep === undefined) continue
      used.add(key)
      out += applyCase(words.join(' '), rep)
      i = idx[n - 1] + 1
      matched = true
      break
    }
    if (!matched) {
      missing.add(normalizeTerm(t.text))
      out += t.text
      i++
    }
  }
  return { text: out, missing: [...missing], used: [...used] }
}

/**
 * Hash of the dictionary pairs a text actually used (STAGE_RU_4, owner 21.12):
 * a product's stamp moves only when a pair it matched changes, not on any edit
 * of the dictionary. A word published later changes the translation itself, so
 * it is caught by the text comparison, not by the stamp.
 */
export function usedPairsHash(terms: Iterable<string>, dict: CompiledDict): string {
  const keys = [...new Set(terms)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return sha(keys.map((k) => k + '\t' + (dict.map.get(k) ?? '')).join('\n'))
}
