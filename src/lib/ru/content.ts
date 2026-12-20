/**
 * ru of the admin texts (STAGE_RU_2, owner 20.12): pages, settings, seo,
 * categories, pickup points, vacancies, vacanciesPage. Pure planning shared by
 * `apply:ru-content` and its tests; the database side is `content-apply.ts`.
 *
 * A translation file (`scripts/seed/ru/content/*.json`) is a list of documents,
 * each with its fields: path (array / block rows by their id), the exact uk the
 * translation was made from, and the ru. A field whose uk on the site is no
 * longer that uk is skipped — «нужен новый перевод»; uk is never written.
 */

export type ContentTarget =
  | { collection: string; id: number; slug?: string; global?: undefined }
  | { global: string; collection?: undefined; id?: undefined; slug?: undefined }

/** A text, or a rich text (Lexical JSON) of the legal pages. */
export type ContentField = { path: string; uk: unknown; ru: unknown }
export type ContentDocFile = { target: ContentTarget; fields: ContentField[] }

export type ContentChange = { path: string; from: unknown; to: unknown }
export type ContentSkip = { path: string; reason: 'uk-changed' | 'placeholders'; ukNow: unknown }
export type ContentDocPlan = {
  target: ContentTarget
  changes: ContentChange[]
  skipped: ContentSkip[]
  same: number
}

export const targetLabel = (t: ContentTarget): string =>
  t.global ? t.global : `${t.collection}/${t.id}${t.slug ? ':' + t.slug : ''}`

/** Plain text of a value: a string as it is, a Lexical document as its text runs. */
export function plainText(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  const out: string[] = []
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return
    const node = n as { text?: unknown; children?: unknown[]; root?: unknown; type?: string }
    if (typeof node.text === 'string') out.push(node.text)
    if (node.root) walk(node.root)
    for (const c of node.children ?? []) walk(c)
    if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'listitem')
      out.push('\n')
  }
  walk(v)
  return out.join('').trim()
}

/** `{…}` placeholders of a template, sorted (a set with repeats). */
export function placeholders(s: string): string[] {
  return (s.match(/\{[^{}]*\}/g) ?? []).sort()
}

export const samePlaceholders = (a: string, b: string): boolean =>
  JSON.stringify(placeholders(a)) === JSON.stringify(placeholders(b))

type Row = { id?: unknown; [k: string]: unknown }

/** Value at a path: object keys, and inside an array the row with that id. */
export function getAt(doc: unknown, path: string): unknown {
  let cur: unknown = doc
  for (const seg of path.split('.')) {
    if (cur == null) return undefined
    if (Array.isArray(cur)) cur = (cur as Row[]).find((r) => r?.id === seg)
    else if (typeof cur === 'object') cur = (cur as Record<string, unknown>)[seg]
    else return undefined
  }
  return cur
}

/** JSON with object keys sorted: jsonb (rich text) comes back with its keys reordered. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']'
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return (
      '{' +
      Object.keys(o)
        .filter((k) => o[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stable(o[k]))
        .join(',') +
      '}'
    )
  }
  return JSON.stringify(v ?? null)
}

export const deepEqual = (a: unknown, b: unknown): boolean => stable(a) === stable(b)

/** The plan of one document: what to write, what to skip, what is already there. */
export function planContentDoc(file: ContentDocFile, uk: unknown, ru: unknown): ContentDocPlan {
  const plan: ContentDocPlan = { target: file.target, changes: [], skipped: [], same: 0 }
  for (const f of file.fields) {
    if (typeof f.uk === 'string' && typeof f.ru === 'string' && !samePlaceholders(f.uk, f.ru)) {
      plan.skipped.push({ path: f.path, reason: 'placeholders', ukNow: getAt(uk, f.path) })
      continue
    }
    const ukNow = getAt(uk, f.path)
    if (!deepEqual(ukNow, f.uk)) {
      plan.skipped.push({ path: f.path, reason: 'uk-changed', ukNow: ukNow ?? null })
      continue
    }
    const ruNow = getAt(ru, f.path) ?? null
    if (deepEqual(ruNow, f.ru)) plan.same++
    else plan.changes.push({ path: f.path, from: ruNow, to: f.ru })
  }
  return plan
}

/**
 * The revert of one journaled document: back to «було» only where the ru is
 * still «стало» (a later edit by a person wins).
 */
export function planContentRevert(
  changes: ContentChange[],
  ru: unknown,
): { set: Map<string, unknown>; changes: ContentChange[] } {
  const set = new Map<string, unknown>()
  const out: ContentChange[] = []
  for (const c of changes) {
    const now = getAt(ru, c.path) ?? null
    if (!deepEqual(now, c.to)) continue
    set.set(c.path, c.from ?? null)
    out.push({ path: c.path, from: now, to: c.from ?? null })
  }
  return { set, changes: out }
}

/** The part of a Payload field config the builder reads. */
export type FieldLike = {
  name?: string
  type: string
  localized?: boolean
  required?: boolean
  flattenedFields?: FieldLike[]
  fields?: FieldLike[]
  blocks?: { slug: string; flattenedFields?: FieldLike[]; fields?: FieldLike[] }[]
}

// System columns and the orderable key are not sent back.
const SKIP = new Set(['id', 'createdAt', 'updatedAt', 'globalType', '_order'])
const NO_DATA = new Set(['ui', 'join'])

const childFields = (f: { flattenedFields?: FieldLike[]; fields?: FieldLike[] }): FieldLike[] =>
  f.flattenedFields ?? f.fields ?? []

/**
 * The data of a ru write of one document (audit п. 7): the uk document with
 * every localized value replaced by its ru — `set` (path → value) where given,
 * else the stored ru; a required field with no ru gets the uk value (Payload
 * and the NOT NULL column refuse an empty required field; the site shows uk
 * there anyway). Array and block rows keep the ids of the uk document,
 * non-localized values are the uk (= shared) ones. `expect` gets the ru each
 * `set` path must hold afterwards.
 */
export function buildLocaleData(
  fields: FieldLike[],
  uk: Record<string, unknown>,
  ru: Record<string, unknown> | null | undefined,
  set: ReadonlyMap<string, unknown>,
  expect: Map<string, unknown> = new Map(),
): Record<string, unknown> {
  const walk = (
    fs: FieldLike[],
    u: Record<string, unknown>,
    r: Record<string, unknown> | null | undefined,
    path: string,
    top: boolean,
  ): Record<string, unknown> => {
    const out: Record<string, unknown> = {}
    for (const f of fs) {
      if (!f.name || NO_DATA.has(f.type) || (top && SKIP.has(f.name))) continue
      if (!(f.name in u) && !(r && f.name in r)) continue
      const p = path ? `${path}.${f.name}` : f.name
      const uv = u[f.name]
      const rv = r?.[f.name]
      if (f.type === 'group' || f.type === 'tab') {
        out[f.name] =
          uv && typeof uv === 'object'
            ? walk(
                childFields(f),
                uv as Record<string, unknown>,
                rv as Record<string, unknown> | undefined,
                p,
                false,
              )
            : uv
      } else if (f.type === 'array' || f.type === 'blocks') {
        if (f.localized) {
          // A localized list has its own ru rows: kept as stored (none on this site).
          out[f.name] = rv ?? null
          continue
        }
        if (!Array.isArray(uv)) {
          out[f.name] = uv
          continue
        }
        const ruRows = new Map(((rv as Row[] | undefined) ?? []).map((x) => [x?.id, x]))
        out[f.name] = (uv as Row[]).map((row) => {
          const rp = `${p}.${String(row.id)}`
          const sub =
            f.type === 'blocks'
              ? childFields(f.blocks?.find((b) => b.slug === row.blockType) ?? {})
              : childFields(f)
          const rr = ruRows.get(row.id) as Record<string, unknown> | undefined
          const data = walk(sub, row, rr, rp, false)
          data.id = row.id
          if (f.type === 'blocks') {
            data.blockType = row.blockType
            if ('blockName' in row) data.blockName = row.blockName
          }
          return data
        })
      } else if (f.localized) {
        let v = set.has(p) ? set.get(p) : rv
        if ((v == null || v === '') && f.required) v = uv
        out[f.name] = v ?? null
        if (set.has(p)) expect.set(p, v ?? null)
      } else {
        out[f.name] = uv
      }
    }
    return out
  }
  return walk(fields, uk, ru, '', true)
}
