/**
 * Model (generation) resolution for the Prom import (Р60, Р48, Р11, Р49).
 *
 * Products have no model column; the generation is inferred from the Prom group
 * («Назва_групи») plus the compatibility characteristic («Сумісність з моделлю»);
 * the product name (body index, twin, year span) picks the generation and beats
 * the group (Р79). Most groups map 1:1 (or twin / two-gen) to
 * reference models via GROUP_MODEL. The 5 category-groups (disks, axles, gearbox,
 * engines, root) carry no model in the group name — resolved from compatibility,
 * always flagged for review (Р48). Tyres/disks don't need a model (Р49).
 */

export type ModelLite = {
  brand: string
  name: string
  slug: string
  gen?: string
  from?: number
  to?: number
  /** Twin model slug (other brand, same car — Р11). */
  twin?: string
}

export type ModelResolution = {
  /** Primary generation slug (null = undetermined). */
  modelSlug: string | null
  /** Twin / extra compatible generations → alsoFits (Р11/Р53). */
  alsoFitsSlugs: string[]
  /** Review reason codes to add (model / model_unknown_gen). */
  reasons: string[]
}

/** Prom group → reference model slug(s). First = primary, rest = alsoFits. */
export const GROUP_MODEL: Record<string, string[]> = {
  'Nissan navara pathfinder r51': ['navara-d40-2005', 'pathfinder-r51-2005'],
  'Ford ranger / Mazda BT-50 06-12p': ['ranger-2006', 'bt-50-2006'],
  'Ford Ranger / Mazda B2500 1998–2006': ['ranger-1998', 'b2500-1998'],
  'Kia Sorento 2002-2014': ['sorento-i-2002'],
  'Mitsubishi Pajero Sport 1 1996-2008р': ['pajero-sport-i-1996'],
  'Mitsubishi L200 2005–2015 2.5 D1-D': ['l200-iv-2005'],
  'Jeep Grand Cherokee 2004-2007 3.1d': ['grand-cherokee-wj-wg-1999'],
  'Mercedes ML W163': ['ml-w163-1997'],
  'Nissan X-Trail T30-T31 2000-2014': ['x-trail-t30-2001', 'x-trail-t31-2007'],
  'Mitsubishi Pajero Wagon': ['pajero-wagon-iii-1999'],
  'Mitsubishi l200 1996-2005р': ['l200-iii-1996'],
  'Volkswagen Crafter': ['crafter-2006'],
  'Huyndai Santa-Fe 1 2.0D CRDI 2004-2010': ['santa-fe-i-2000'],
  'Volkswagen T5 2003-2009': ['transporter-t5-2003'],
  'Toyota Hilux 2005–2015 3.0D': ['hilux-vii-2005'],
  'Ssangyong Actyon 2005 – 2011р': ['actyon-i-2006'],
  'Jeep Patriot|Compass 2011-2017': ['patriot-2011', 'compass-2011'],
  'Volkswagen Touareg 3.0 tdi 2002 по 2010': ['touareg-i-2002'],
  'Volvo XC90 (2002-2015)': ['xc90-i-2002'],
  'SsangYong Rexton (2001-2006)': ['rexton-i-2001'],
  'Toyota Land Cruiser Prado 90 (1996–2002)': ['land-cruiser-prado-90-1996'],
  'Hyundai Terracan 2.9 Внедорожник 5 дв.: I': ['terracan-2001'],
  'Toyota RAV4 2 2.0 D 4WD 2000 - 2005': ['rav4-ii-2000'],
  'BMW X5 E53 3.0D M57': ['x5-e53-1999'],
  'Peugeot Landtrek/Fiat Titano 2020-2026': ['landtrek-2020', 'titano-2020'],
  'Great Wall Safe 2001-2009': ['safe-2001'],
  'Isuzu D-MAX': ['d-max'],
}

/** Groups that are categories, not models — resolve from compatibility (Р48). */
export const CATEGORY_GROUPS = new Set([
  'Диски и резина',
  'Мосты,Редукторы',
  'АКПП/МКПП',
  'Двигуни',
  'Корневая группа',
])

/** Part-type names that don't require a model (Р49 — matched by size). */
export const SIZE_MATCHED_TYPES = new Set(['Шини', 'Диски'])

/** All 4-digit years mentioned in a string. */
export function yearsIn(text: string): number[] {
  const out: number[] = []
  for (const m of text.matchAll(/\b(19\d{2}|20\d{2})\b/g)) out.push(Number(m[1]))
  return out
}

const twoDigitYear = (yy: number) => (yy >= 50 ? 1900 + yy : 2000 + yy)

/**
 * Year span named in a text: 4-digit years plus short ranges «06-12», «98–06»
 * and «2006-12». A short range counts only when it reads as model years
 * (1985–2030, ascending, ≤ 20 years); «46/13», «3.692» or «R16-17» never do.
 */
export function yearSpan(text: string): { lo: number; hi: number } | null {
  const ys = yearsIn(text)
  for (const m of text.matchAll(
    /(?<![\d.,/\p{L}-])((?:19|20)?\d{2})\s?[-–—]\s?(\d{2})(?![\d.,/-])/gu,
  )) {
    const a = m[1]
    const b = Number(m[2])
    let lo: number
    let hi: number
    if (a.length === 4) {
      lo = Number(a)
      hi = Math.floor(lo / 100) * 100 + b
      if (hi < lo) hi += 100
    } else {
      lo = twoDigitYear(Number(a))
      hi = twoDigitYear(b)
    }
    if (lo < 1985 || hi > 2030 || hi < lo || hi - lo > 20) continue
    ys.push(lo, hi)
  }
  return ys.length ? { lo: Math.min(...ys), hi: Math.max(...ys) } : null
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Body index of a generation (D22, T31, III) as a whole word of the text. */
function mentionsGen(text: string, gen: string): boolean {
  // Indexes with a digit (D22, T31, E53) match in any case («d40»); Roman ones
  // (III, IV) only in capitals, so lower-case words never count.
  return /\d/.test(gen)
    ? new RegExp(`(?<![\\p{L}\\d])${escapeRe(gen)}(?!\\d)`, 'iu').test(text)
    : new RegExp(`(?<![\\p{L}\\d])${escapeRe(gen)}(?![\\p{L}\\d])`, 'u').test(text)
}

/** Model name as a word of the text; «BT-50» also matches «BT50» / «BT 50». */
export function mentionsName(text: string, name: string): boolean {
  const body = name
    .split(/[-\s]+/)
    .map(escapeRe)
    .join('[-\\s]?')
  return new RegExp(`(?<![\\p{L}\\d])${body}(?![\\p{L}\\d])`, 'iu').test(text)
}

/** Twin models of a generation (other brand, same car — Р11), both directions. */
export function twinsOf(gen: ModelLite, models: ModelLite[]): ModelLite[] {
  return models.filter((m) => m.slug !== gen.slug && (m.twin === gen.slug || gen.twin === m.slug))
}

/** Generations of the same model as `m` (same brand + name), reference order. */
function generationsOf(m: ModelLite, models: ModelLite[]): ModelLite[] {
  return models.filter((x) => x.brand === m.brand && x.name === m.name)
}

export type GenDecision = { gen: ModelLite | null; mixed: boolean }

/** One name's verdict: decided generation, mixed signs, or nothing. */
function decideInName(gens: ModelLite[], text: string, models: ModelLite[]): GenDecision {
  const none: GenDecision = { gen: null, mixed: false }
  const byIndex = gens.filter((g) => g.gen && mentionsGen(text, g.gen))
  if (byIndex.length === 1) return { gen: byIndex[0], mixed: false }

  // Twins of several generations named («B2500 BT-50») = fits them all.
  const byTwin = gens.filter((g) =>
    twinsOf(g, models).some((t) => t.name !== g.name && mentionsName(text, t.name)),
  )
  if (byTwin.length > 1) return none
  const soft = new Set<ModelLite>(byTwin)

  const span = yearSpan(text)
  if (span) {
    const fit = gens.filter(
      (g) => g.from != null && span.lo >= g.from - 1 && span.hi <= (g.to ?? 9999) + 1,
    )
    if (fit.length === 1) soft.add(fit[0])
    else {
      // A span over several generations («1998–2012») or one boundary year
      // («2006») = fits them all, decides nothing.
      const overlap = gens.filter(
        (g) => g.from != null && span.hi >= g.from && span.lo <= (g.to ?? 9999),
      )
      if (overlap.length > 1) return none
    }
  }
  if (soft.size === 1) return { gen: [...soft][0], mixed: false }
  return { gen: null, mixed: soft.size > 1 }
}

/**
 * Which of several generations of one model the product names point to
 * (owner 03.12, STAGE_MODEL_GEN_FIX, Р79). Per name (uk, ru):
 * 1. a body index (D22/D40, T30/T31…) of exactly one generation decides — over
 *    years, twins and the Prom group;
 * 2. otherwise the softer signs: a twin name (B2500 → old Ranger, BT-50 → new)
 *    and a year span lying wholly inside one generation (±1 year). Twins or a
 *    span of several generations, or a single boundary year (2005, 2006),
 *    decide nothing. Twin and years for different generations → mixed.
 * Names that decide differently (uk new, ru old) → mixed: keep the default,
 * send to review.
 */
export function decideGeneration(
  gens: ModelLite[],
  names: string[],
  models: ModelLite[],
): GenDecision {
  const verdicts = names.filter(Boolean).map((n) => decideInName(gens, n, models))
  if (verdicts.some((v) => v.mixed)) return { gen: null, mixed: true }
  const decided = [...new Set(verdicts.map((v) => v.gen).filter((g): g is ModelLite => !!g))]
  if (decided.length === 1) return { gen: decided[0], mixed: false }
  return { gen: null, mixed: decided.length > 1 }
}

/**
 * alsoFits once the generation is decided: the source list without the other
 * generations and their twins, plus the decided generation's own twins
 * (D22 keeps no Pathfinder R51; the new Ranger gets BT-50, not B2500).
 */
function alsoFitsFor(gen: ModelLite, source: string[], models: ModelLite[]): string[] {
  const own = twinsOf(gen, models)
  const drop = new Set<string>([gen.slug])
  for (const o of generationsOf(gen, models)) {
    if (o.slug === gen.slug) continue
    drop.add(o.slug)
    for (const t of twinsOf(o, models)) if (!own.includes(t)) drop.add(t.slug)
  }
  return [...new Set([...source.filter((s) => !drop.has(s)), ...own.map((t) => t.slug)])]
}

/** Match compatibility tokens («A|B|C») to reference models by name. */
function modelsFromCompat(compat: string, models: ModelLite[]): ModelLite[][] {
  const tokens = compat
    .split('|')
    .map((t) => t.trim())
    .filter(Boolean)
  return tokens.map((tok) => {
    const low = tok.toLowerCase()
    return models.filter(
      (m) => low.includes(m.name.toLowerCase()) || m.name.toLowerCase().includes(low),
    )
  })
}

/**
 * Resolve a product's model. `group` is «Назва_групи», `name` the uk name,
 * `compat` the «Сумісність з моделлю» value, `models` the reference list,
 * `partTypeName` the markup type (to skip model for tyres/disks), `nameAlt`
 * the ru name (its index / twins / years count too).
 */
export function resolveModel(
  group: string,
  name: string,
  compat: string,
  models: ModelLite[],
  partTypeName = '',
  nameAlt = '',
): ModelResolution {
  const g = group.trim()
  const names = [name, nameAlt]

  // 1. Known model-group (Р60). The group gives the default; a name pointing to
  //    another generation of the same model wins (Р79).
  const mapped = GROUP_MODEL[g]
  if (mapped) {
    const primary = models.find((m) => m.slug === mapped[0])
    const gens = primary ? generationsOf(primary, models) : []
    if (gens.length > 1) {
      const d = decideGeneration(gens, names, models)
      if (d.gen) {
        return {
          modelSlug: d.gen.slug,
          alsoFitsSlugs: alsoFitsFor(d.gen, mapped, models),
          reasons: [],
        }
      }
      if (d.mixed) {
        return { modelSlug: mapped[0], alsoFitsSlugs: mapped.slice(1), reasons: ['model'] }
      }
    }
    // Twin pair, single generation or a span over both: primary + rest.
    return { modelSlug: mapped[0], alsoFitsSlugs: mapped.slice(1), reasons: [] }
  }

  // 2. Tyres / disks — model not required (Р49).
  if (SIZE_MATCHED_TYPES.has(partTypeName)) {
    return { modelSlug: null, alsoFitsSlugs: [], reasons: [] }
  }

  // 3. Category-group or unknown group — resolve from compatibility, review (Р48).
  const groups = modelsFromCompat(compat, models)
  const flat = [...new Set(groups.flat().map((m) => m.slug))]
  if (!flat.length) {
    return { modelSlug: null, alsoFitsSlugs: [], reasons: ['model'] }
  }
  // Primary: first token; when it names several generations, the name decides.
  const first = groups.find((cands) => cands.length > 0) ?? []
  const decided = first.length > 1 ? decideGeneration(first, names, models).gen : null
  const primary = decided ?? first[0] ?? null
  // alsoFits is recomputed only when the name moved the generation off the default.
  const moved = decided && decided.slug !== first[0]?.slug ? decided : null
  return {
    modelSlug: primary?.slug ?? null,
    alsoFitsSlugs: moved
      ? alsoFitsFor(moved, flat, models)
      : flat.filter((s) => s !== primary?.slug),
    // Category-group model is always a best guess → human confirms (Р48).
    reasons: ['model'],
  }
}
