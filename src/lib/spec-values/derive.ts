/**
 * Category characteristics (`specValues`) of existing products, derived from
 * the product name and the Prom «Додатково» rows (`specs`) — the one-off fill
 * of ROADMAP «Відкладене» (investigation 03.12,
 * docs/stages/STAGE_SPEC_VALUES_PROMPT.md):
 *  - disks: «Діаметр» (`diameter`, R15…) from the name «R16» / «Р17» and
 *    «Діаметр колеса/диска» 16" in «Додатково»; «PCD» (`pcd`) from the name
 *    «6x139.7», checked against «Кількість кріпильних отворів»;
 *  - tires: «Розмір шини» (`tireSize`) and «Діаметр» from «245/75/R16» in the name;
 *  - engines (assembled): «Код двигуна» (`engineCode`) from the name, only the
 *    engine-code families of the catalog.
 * Pure: a value is returned only when the sources agree; anything else is a
 * doubt for the manual list, never a guess.
 */

export type SpecRow = { label: string; value: string }
export type Doubt = { key: string; text: string }
export type Derived = { values: Record<string, string>; doubts: Doubt[] }

/** Wheel diameters of the «Шини та диски» template (R14…R20) plus R13/R21/R22. */
const DIAMETER_MIN = 13
const DIAMETER_MAX = 22

/**
 * Standard bolt-circle diameters, mm. «6x139» is not one (it is a shorthand of
 * 6x139.7) — such a value goes to the manual list, not written as is.
 */
const STANDARD_PCD = new Set([
  '98',
  '100',
  '105',
  '108',
  '110',
  '112',
  '114.3',
  '115',
  '118',
  '120',
  '127',
  '130',
  '135',
  '139.7',
  '150',
  '160',
  '165.1',
  '170',
])

const uniq = (xs: string[]) => [...new Set(xs)]

/** «R16», «r 16», «Р17» (Cyrillic) in a text → ['R16', 'R17']. */
export function diametersInName(name: string): string[] {
  const out: string[] = []
  for (const m of name.matchAll(/(?<![\p{L}\d])[RrРр]\s?(\d{2})(?!\d)/gu)) {
    const n = Number(m[1])
    if (n >= DIAMETER_MIN && n <= DIAMETER_MAX) out.push(`R${n}`)
  }
  // «235/75r15», «215\60\R16» — the R glued to the tire size.
  for (const m of name.matchAll(/\d{2}\s*[RrРр]\s?(\d{2})(?!\d)/gu)) {
    const n = Number(m[1])
    if (n >= DIAMETER_MIN && n <= DIAMETER_MAX) out.push(`R${n}`)
  }
  return uniq(out)
}

/** «16"» / «16» of «Діаметр колеса/диска» → 'R16'; null — not a diameter. */
export function diameterFromSpec(value: string): string | null {
  const m = /^\s*[RrРр]?\s?(\d{2})(?:[.,]0+)?\s*(?:["″”]|дюйм\S*)?\s*$/u.exec(value)
  if (!m) return null
  const n = Number(m[1])
  return n >= DIAMETER_MIN && n <= DIAMETER_MAX ? `R${n}` : null
}

/** «6x139.7», «5×114,3», «6х139» (Cyrillic х) → [{ holes: 6, circle: '139.7' }]. */
export function pcdsInName(name: string): { holes: number; circle: string }[] {
  const out: { holes: number; circle: string }[] = []
  for (const m of name.matchAll(
    /(?<!\d)([4-8])\s*[xX×хХ*]\s*(\d{2,3}(?:[.,]\d{1,2})?)(?![\d.,]*\d)/gu,
  )) {
    out.push({ holes: Number(m[1]), circle: m[2].replace(',', '.') })
  }
  return out
}

const specOf = (specs: SpecRow[], re: RegExp) =>
  specs.find((s) => re.test(s.label.trim()))?.value?.trim() || null

/** Disk: diameter (name + «Додатково») and PCD (name, holes checked). */
export function deriveDisk(name: string, specs: SpecRow[]): Derived {
  const values: Record<string, string> = {}
  const doubts: Doubt[] = []

  const fromName = diametersInName(name)
  const rawSpec = specOf(specs, /^діаметр колеса/i)
  const fromSpec = rawSpec ? diameterFromSpec(rawSpec) : null
  if (fromName.length > 1)
    doubts.push({ key: 'diameter', text: `діаметр: у назві кілька (${fromName.join(', ')})` })
  else if (fromName.length === 1 && fromSpec && fromName[0] !== fromSpec)
    doubts.push({
      key: 'diameter',
      text: `діаметр: у назві ${fromName[0]}, у «Додатково» ${rawSpec}`,
    })
  else if (fromName[0] ?? fromSpec) values.diameter = (fromName[0] ?? fromSpec) as string
  else if (rawSpec)
    doubts.push({ key: 'diameter', text: `діаметр: «${rawSpec}» у «Додатково» не розібрано` })
  else doubts.push({ key: 'diameter', text: 'діаметр: немає ні в назві, ні в «Додатково»' })

  const pcds = uniq(pcdsInName(name).map((p) => `${p.holes}x${p.circle}`))
  const holesRaw = specOf(specs, /кріпильних отвор/i)
  const holes = holesRaw && /^\d+$/.test(holesRaw) ? Number(holesRaw) : null
  if (pcds.length > 1) doubts.push({ key: 'pcd', text: `PCD: у назві кілька (${pcds.join(', ')})` })
  else if (!pcds.length) doubts.push({ key: 'pcd', text: 'PCD: немає в назві' })
  else {
    const [h, c] = pcds[0].split('x')
    if (!STANDARD_PCD.has(c))
      doubts.push({ key: 'pcd', text: `PCD: «${pcds[0]}» — нестандартне коло (139.7?)` })
    else if (holes != null && holes !== Number(h))
      doubts.push({ key: 'pcd', text: `PCD: у назві ${pcds[0]}, у «Додатково» отворів ${holes}` })
    else values.pcd = pcds[0]
  }
  return { values, doubts }
}

/** «245/75/R16», «LT235/75R17», «215\60\R16» → 'LT235/75 R17'. */
export function tireSizesInName(name: string): { size: string; diameter: string }[] {
  const out: { size: string; diameter: string }[] = []
  const re = /(?<![\p{L}\d])(LT)?\s?(\d{3})\s*[/\\]\s*(\d{2})\s*[/\\]?\s*[RrРр]\s?(\d{2})(?!\d)/gu
  for (const m of name.matchAll(re)) {
    const lt = m[1] ? 'LT' : ''
    out.push({ size: `${lt}${m[2]}/${m[3]} R${m[4]}`, diameter: `R${Number(m[4])}` })
  }
  return out
}

/** Tire: size and diameter from the name, width / profile checked against «Додатково». */
export function deriveTire(name: string, specs: SpecRow[]): Derived {
  const values: Record<string, string> = {}
  const doubts: Doubt[] = []
  const sizes = uniq(tireSizesInName(name).map((s) => s.size))
  if (sizes.length > 1) {
    doubts.push({ key: 'tireSize', text: `розмір шини: у назві кілька (${sizes.join(', ')})` })
    return { values, doubts }
  }
  if (!sizes.length) {
    doubts.push({ key: 'tireSize', text: 'розмір шини: немає в назві' })
    return { values, doubts }
  }
  const t = tireSizesInName(name)[0]
  const width = specOf(specs, /^ширина шини/i)?.match(/\d{3}/)?.[0]
  const profile = specOf(specs, /^висота профілю/i)?.match(/\d{2}/)?.[0]
  const [w, h] = t.size.replace(/^LT/, '').split(' ')[0].split('/')
  if ((width && width !== w) || (profile && profile !== h)) {
    doubts.push({
      key: 'tireSize',
      text: `розмір шини: у назві ${t.size}, у «Додатково» ${width ?? '?'}/${profile ?? '?'}`,
    })
    return { values, doubts }
  }
  values.tireSize = t.size
  values.diameter = t.diameter
  return { values, doubts }
}

/**
 * Engine-code families of the catalog (Nissan YD, Mazda/Ford WL, Mitsubishi
 * 4D56/4M4x, Kia D4xx, Toyota 1KD/1KZ, SsangYong D20/D27, Peugeot/Fiat D20TCIE,
 * Mercedes OM, Volvo D5244T). A part number (5131153, 101028H8A0) is not a code.
 */
const ENGINE_CODE_RES: RegExp[] = [
  /(?<![\p{L}\d])(YD\d{2}[A-Z]*i?)(?![\p{L}\d])/giu,
  /(?<![\p{L}\d])(WL[A-Z0-9]{0,2}(?:-T)?)(?![\p{L}\d])/gu,
  /(?<![\p{L}\d])(4D5[56]|4M4[01])(?![\p{L}\d])/gu,
  /(?<![\p{L}\d])(D4[A-Z]{2})(?![\p{L}\d])/gu,
  /(?<![\p{L}\d])(\dK[DZ]-?[A-Z]{1,3})(?![\p{L}\d])/gu,
  /(?<![\p{L}\d])(D\d{2}DTR?|D20TCIE)(?![\p{L}\d])/gu,
  /(?<![\p{L}\d])(OM\s?\d{3})(?![\p{L}\d])/gu,
  /(?<![\p{L}\d])(D5244T\d*)(?![\p{L}\d])/gu,
]

export function engineCodesInName(name: string): string[] {
  const out: string[] = []
  for (const re of ENGINE_CODE_RES) for (const m of name.matchAll(re)) out.push(m[1])
  return uniq(out)
}

/** Assembled engine: «Код двигуна» from the name. */
export function deriveEngine(name: string): Derived {
  const codes = engineCodesInName(name)
  if (codes.length === 1) return { values: { engineCode: codes[0] }, doubts: [] }
  const text = codes.length
    ? `код двигуна: у назві кілька (${codes.join(', ')})`
    : 'код двигуна: не знайдено в назві'
  return { values: {}, doubts: [{ key: 'engineCode', text }] }
}

export type SpecKind = 'disk' | 'tire' | 'engine'

export function deriveFor(kind: SpecKind, name: string, specs: SpecRow[]): Derived {
  if (kind === 'disk') return deriveDisk(name, specs)
  if (kind === 'tire') return deriveTire(name, specs)
  return deriveEngine(name)
}

export type CurrentSpecValue = {
  id?: string | null
  key?: string | null
  label: string
  value: string
}
export type TemplateSpec = { key: string; name: string }

export type ProductPlan = {
  /** Rows to write: the current ones (ids kept) + the new ones. null — nothing to write. */
  next: { id?: string; key: string; label: string; value: string }[] | null
  added: Record<string, string>
  /** Already there with the same value. */
  same: string[]
  /** Filled by hand with another value — kept. */
  kept: { key: string; current: string; derived: string }[]
  /** Doubts about keys still empty (a filled key — by hand or earlier — is moot). */
  doubts: Doubt[]
}

/**
 * What to write into a product's `specValues`: only keys that are empty now;
 * a value someone filled (equal or not) is never touched. A repeated run on a
 * filled product gives `next: null`.
 */
export function planSpecValues(
  current: CurrentSpecValue[],
  derived: Derived,
  template: TemplateSpec[],
): ProductPlan {
  const added: Record<string, string> = {}
  const same: string[] = []
  const kept: ProductPlan['kept'] = []
  const rows = current.map((r) => ({
    ...(r.id ? { id: r.id } : {}),
    key: r.key ?? '',
    label: r.label,
    value: r.value,
  }))
  for (const t of template) {
    const v = derived.values[t.key]
    if (!v) continue
    const at = rows.find((r) => r.key === t.key)
    if (at && at.value.trim()) {
      if (at.value.trim() === v) same.push(t.key)
      else kept.push({ key: t.key, current: at.value, derived: v })
      continue
    }
    if (at) at.value = v
    else rows.push({ key: t.key, label: t.name, value: v })
    added[t.key] = v
  }
  return {
    next: Object.keys(added).length ? rows : null,
    added,
    same,
    kept,
    doubts: derived.doubts.filter(
      (d) => !(d.key in added) && !rows.some((r) => r.key === d.key && r.value.trim()),
    ),
  }
}
