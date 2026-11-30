/**
 * Model (generation) resolution for the Prom import (Р60, Р48, Р11, Р49).
 *
 * Products have no model column; the generation is inferred from the Prom group
 * («Назва_групи») plus the compatibility characteristic («Сумісність з моделлю»)
 * and the years in the product name. Most groups map 1:1 (or twin / two-gen) to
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

/** Pick, among same-name generations, the one whose [from,to] covers a year. */
function genByYear(cands: ModelLite[], name: string): ModelLite | null {
  const years = yearsIn(name)
  if (!years.length) return null
  for (const y of years) {
    const hit = cands.find((m) => m.from != null && y >= m.from && y <= (m.to ?? 9999))
    if (hit) return hit
  }
  return null
}

/**
 * Resolve the X-Trail-style two-generation group: a single gen token (T30/T31)
 * or a decisive year pins one; otherwise primary + the rest as alsoFits.
 */
function resolveGenSplit(slugs: string[], name: string, models: ModelLite[]): ModelResolution {
  const cands = slugs.map((s) => models.find((m) => m.slug === s)).filter(Boolean) as ModelLite[]
  const lower = name.toLowerCase()
  // Pin by a gen token only when exactly one of the candidate gens is mentioned
  // (a "T30-T31" name mentions both → ambiguous, fall through to the year range).
  const tokenHits = cands.filter((m) => m.gen && lower.includes(m.gen.toLowerCase()))
  if (tokenHits.length === 1) {
    return { modelSlug: tokenHits[0].slug, alsoFitsSlugs: [], reasons: [] }
  }
  // A year range fully inside one generation (±1y tolerance) pins it; a range
  // that spans both (e.g. 2000–2014) stays primary + alsoFits.
  const ys = yearsIn(name)
  if (ys.length) {
    const lo = Math.min(...ys)
    const hi = Math.max(...ys)
    const within = cands.find((m) => m.from != null && lo >= m.from - 1 && hi <= (m.to ?? 9999) + 1)
    if (within) return { modelSlug: within.slug, alsoFitsSlugs: [], reasons: [] }
  }
  return { modelSlug: slugs[0], alsoFitsSlugs: slugs.slice(1), reasons: [] }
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
 * `partTypeName` the markup type (to skip model for tyres/disks).
 */
export function resolveModel(
  group: string,
  name: string,
  compat: string,
  models: ModelLite[],
  partTypeName = '',
): ModelResolution {
  const g = group.trim()

  // 1. Known model-group.
  const mapped = GROUP_MODEL[g]
  if (mapped) {
    if (mapped.length > 1 && isTwoGenerationGroup(mapped, models)) {
      return resolveGenSplit(mapped, name, models)
    }
    // Twin pair (different models): primary + alsoFits, no review.
    return { modelSlug: mapped[0], alsoFitsSlugs: mapped.slice(1), reasons: [] }
  }

  // 2. Tyres / disks — model not required (Р49).
  if (SIZE_MATCHED_TYPES.has(partTypeName)) {
    return { modelSlug: null, alsoFitsSlugs: [], reasons: [] }
  }

  // 3. Category-group or unknown group — resolve from compatibility, review (Р48).
  const groups = modelsFromCompat(compat, models)
  const flat = groups.flat()
  if (!flat.length) {
    return { modelSlug: null, alsoFitsSlugs: [], reasons: ['model'] }
  }
  // Primary: first token; disambiguate its generation by year when needed.
  const first = groups.find((cands) => cands.length > 0) ?? []
  let primary: ModelLite | null = null
  if (first.length === 1) primary = first[0]
  else if (first.length > 1) primary = genByYear(first, name) ?? first[0]
  const alsoFits = flat.filter((m) => m.slug !== primary?.slug).map((m) => m.slug)
  return {
    modelSlug: primary?.slug ?? null,
    alsoFitsSlugs: [...new Set(alsoFits)],
    // Category-group model is always a best guess → human confirms (Р48).
    reasons: ['model'],
  }
}

/** True when the mapped slugs are generations of the SAME model (X-Trail). */
function isTwoGenerationGroup(slugs: string[], models: ModelLite[]): boolean {
  const names = slugs.map((s) => models.find((m) => m.slug === s)?.name)
  return names.every((n) => n && n === names[0])
}
