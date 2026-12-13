/**
 * Part type and position from a product name (batch 26, Р54, CATALOG_PLAN §7):
 * the client's table has no type or side columns — they are read from «Назва».
 * The dictionary is built from the part-types reference itself (each name split
 * on «/» into alternatives, the remark in brackets dropped) plus the type's
 * `aliases[]` from Payload («Типи деталей → Синоніми»; starting set —
 * `pnpm seed:part-aliases`, owner 13.12), read only from there. A phrase
 * matches when every one of its words starts a word of the name (a word stem, so
 * «двері» matches «дверей», «дверка»), in any order. Priority: the earliest
 * match in the name, on a tie the longest phrase (§7). A tie between two types —
 * not recognized. Not recognized or the side the type requires is missing →
 * «на перевірку» (`markup`), never a guess.
 */

import type { Position, PositionRule } from '@/lib/rules/position'

export type TypeRef = {
  id: number
  name: string
  positionRule: PositionRule
  aliases?: string[]
}

const STOP = new Set(['у', 'в', 'з', 'та', 'і', 'й', 'на', 'для', 'до', 'інший', 'або'])

// Latin letters that look Cyrillic, typed by mistake inside a Cyrillic word
// («Cтартер», «Hасос»).
const LATIN_LOOKALIKE: Record<string, string> = {
  a: 'а',
  c: 'с',
  e: 'е',
  i: 'і',
  o: 'о',
  p: 'р',
  x: 'х',
  y: 'у',
  k: 'к',
  m: 'м',
  h: 'н',
  t: 'т',
  b: 'в',
}

function unLatin(w: string): string {
  if (!/\p{Script=Cyrillic}/u.test(w) || !/[a-z]/.test(w)) return w
  return w.replace(/[a-z]/g, (ch) => LATIN_LOOKALIKE[ch] ?? ch)
}

/** Lower-case words of a text (NFC, apostrophes unified, letters / digits / «-»). */
export function words(text: string): string[] {
  return text
    .normalize('NFC')
    .toLocaleLowerCase('uk')
    .replace(/[ʼ’`´]/g, "'")
    .split(/[^\p{L}\p{N}'-]+/u)
    .map((w) => unLatin(w.replace(/^[-']+|[-']+$/g, '')))
    .filter(Boolean)
}

/**
 * Stem of a dictionary word: abbreviations (ABS, ГПК) match whole, short words
 * (≤ 3) as a prefix;
 * 4–5 letters lose the last one («фара» → «фар», «двері» → «двер»); longer
 * ones keep at least 5 («торсіон» → «торсі», «дзеркало» → «дзерка»).
 */
function stem(word: string, upper: boolean): { s: string; exact: boolean } {
  if (upper) return { s: word, exact: true }
  if (word.length <= 3) return { s: word, exact: false }
  if (word.length <= 5) return { s: word.slice(0, -1), exact: false }
  return { s: word.slice(0, Math.max(5, word.length - 2)), exact: false }
}

type Stem = { s: string; exact: boolean }
type Phrase = { typeId: number; stems: Stem[]; length: number }

function phrase(typeId: number, text: string): Phrase | null {
  const raw = text
    .normalize('NFC')
    .split(/[^\p{L}\p{N}'ʼ’-]+/u)
    .filter(Boolean)
  const stems: Stem[] = []
  for (const w of raw) {
    const low = words(w)[0]
    if (!low || STOP.has(low)) continue
    const upper = w.length >= 2 && w === w.toLocaleUpperCase('uk') && /\p{L}/u.test(w)
    stems.push(stem(low, upper))
  }
  if (!stems.length) return null
  return { typeId, stems, length: stems.reduce((n, x) => n + x.s.length, 0) }
}

const phraseKey = (p: Phrase) => p.stems.map((x) => `${x.exact ? '=' : ''}${x.s}`).join(' ')

export type TypeDictionary = { phrases: Phrase[]; byId: Map<number, TypeRef> }

/** Phrases of a type name: alternatives split on «/», the bracketed remark dropped. */
function namePhrases(name: string): string[] {
  return name
    .replace(/\([^)]*\)/g, ' ')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
}

export function buildTypeDictionary(types: TypeRef[]): TypeDictionary {
  const byId = new Map(types.map((t) => [t.id, t]))
  // A phrase from a type name shared by two types («кардан», «редуктор») is
  // kept only for the type named exactly so — otherwise it decides nothing.
  const fromNames = new Map<string, { p: Phrase; whole: boolean }[]>()
  for (const t of types) {
    for (const alt of namePhrases(t.name)) {
      const p = phrase(t.id, alt)
      if (!p) continue
      const key = phraseKey(p)
      const list = fromNames.get(key) ?? []
      list.push({ p, whole: alt === t.name.trim() })
      fromNames.set(key, list)
    }
  }
  const phrases: Phrase[] = []
  for (const list of fromNames.values()) {
    const owners = new Set(list.map((x) => x.p.typeId))
    if (owners.size === 1) phrases.push(list[0].p)
    else {
      const whole = list.filter((x) => x.whole)
      if (whole.length === 1) phrases.push(whole[0].p)
    }
  }
  for (const t of types) {
    for (const a of t.aliases ?? []) {
      const p = phrase(t.id, a)
      if (p) phrases.push(p)
    }
  }
  return { phrases, byId }
}

const matches = (w: string, x: Stem) => (x.exact ? w === x.s : w.startsWith(x.s))

/** The type a name points to, or null (nothing found, or two types tie). */
export function detectType(name: string, dict: TypeDictionary): TypeRef | null {
  const ws = words(name)
  let best: { pos: number; length: number; typeId: number } | null = null
  let tie = false
  for (const p of dict.phrases) {
    let pos = Infinity
    let ok = true
    for (const x of p.stems) {
      const i = ws.findIndex((w) => matches(w, x))
      if (i < 0) {
        ok = false
        break
      }
      pos = Math.min(pos, i)
    }
    if (!ok) continue
    if (!best || pos < best.pos || (pos === best.pos && p.length > best.length)) {
      best = { pos, length: p.length, typeId: p.typeId }
      tie = false
    } else if (pos === best.pos && p.length === best.length && p.typeId !== best.typeId) {
      tie = true
    }
  }
  if (!best || tie) return null
  return dict.byId.get(best.typeId) ?? null
}

// ------------------------------------------------------------------ position

type Signs = {
  left: boolean
  right: boolean
  front: boolean
  rear: boolean
  pair: boolean
  both: boolean
  driver: boolean
  passenger: boolean
}

/** Side / axis / seat words of a name (uk, and the ru forms seen in Prom names). */
export function positionSigns(name: string): Signs {
  const ws = words(name)
  const has = (re: RegExp) => ws.some((w) => re.test(w))
  const text = ws.join(' ')
  return {
    left: has(/^(лів|лев)/),
    right: has(/^прав/) && !has(/^правил/),
    front: has(/^(передн|перед$|лобов)/),
    rear: has(/^(задн|зад$)/),
    pair: has(/^(пара|парою|комплект)/) || /\bл\s*\+\s*п\b/.test(name.toLowerCase()),
    both: /обидві сторони|обе стороны|універсальн/.test(text),
    driver: has(/^(водійськ|водія|водител)/),
    passenger: has(/^(пасажирськ|пасажира|пассажир)/),
  }
}

/**
 * Position for a type's side rule (§7, Р10): `lr` needs left / right (or a
 * pair / both sides), `fb` front / rear, `seat` driver / passenger; `any` and
 * `none` take what the name says. `null` — the required side is not in the name
 * (or contradicts itself): the row goes to review.
 */
export function detectPosition(name: string, rule: PositionRule): Position | null {
  const s = positionSigns(name)
  const pair = s.pair || (s.left && s.right)
  const side: 'left' | 'right' | 'pair' | 'both' | null = s.both
    ? 'both'
    : pair
      ? 'pair'
      : s.left
        ? 'left'
        : s.right
          ? 'right'
          : null
  const axis: 'front' | 'rear' | null =
    s.front && s.rear ? null : s.front ? 'front' : s.rear ? 'rear' : null
  const seat: 'driver' | 'passenger' | null =
    s.driver && s.passenger ? null : s.driver ? 'driver' : s.passenger ? 'passenger' : null

  const combined = (): Position => {
    if (side === 'pair') return 'pair'
    if (side === 'both') return 'both'
    if (side && axis) return `${axis}-${side}` as Position
    if (side) return side
    if (axis) return axis
    if (seat) return seat
    return 'none'
  }

  switch (rule) {
    case 'lr':
      return side ? combined() : null
    case 'fb':
      if (!axis) return null
      return side === 'left' || side === 'right' ? (`${axis}-${side}` as Position) : axis
    case 'seat':
      return seat
    default:
      return combined()
  }
}
