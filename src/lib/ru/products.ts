import { createHash } from 'node:crypto'

import { sha, translate, type CompiledDict } from './translate'

/**
 * ru of a product from its uk (STAGE_RU_1, owner 20.12): pure planning shared by
 * `apply:ru-products` and the worker job «ru-auto». Two groups, each with its
 * own «авто / вручну» mark and stamp: the name; the condition + «Додатково»
 * (conditionText + specs). A «вручну» group is never planned. A group is due
 * when it was never translated, its stamp (uk values + published dictionary)
 * moved, or its stored ru differs from the translation.
 */

export type RuMode = 'auto' | 'manual'
export type RuAuto = {
  nameMode: RuMode | null
  nameStamp: string | null
  attrsMode: RuMode | null
  attrsStamp: string | null
}

type Row = { id?: string | null; label?: string | null; value?: string | null; key?: string | null }

/** A product read in ONE locale with `fallbackLocale: false`, depth 0. */
export type ProductLocaleDoc = {
  id: number
  sku?: string | null
  slug?: string | null
  name?: string | null
  conditionText?: string | null
  specs?: Row[] | null
  specValues?: Row[] | null
  ruAuto?: Partial<RuAuto> | null
  [k: string]: unknown
}

export type FieldChange = { field: string; from: string | null; to: string }

export type ProductRuPlan = {
  id: number
  sku: string
  nameDue: boolean
  attrsDue: boolean
  /** Groups kept as they are because a person edited them. */
  manual: { name: boolean; attrs: boolean }
  changes: FieldChange[]
  ruAuto: { from: RuAuto; to: RuAuto }
  /** Cyrillic words of the uk text with no published translation. */
  missing: string[]
  write: boolean
}

export function readRuAuto(v: Partial<RuAuto> | null | undefined): RuAuto {
  return {
    nameMode: v?.nameMode ?? null,
    nameStamp: v?.nameStamp ?? null,
    attrsMode: v?.attrsMode ?? null,
    attrsStamp: v?.attrsStamp ?? null,
  }
}

export function nameStampOf(uk: ProductLocaleDoc, dict: CompiledDict): string {
  return sha(['name', uk.name ?? '', dict.hash].join('\n'))
}

export function attrsStampOf(uk: ProductLocaleDoc, dict: CompiledDict): string {
  const specs = (uk.specs ?? []).map((r) => [r.id ?? '', r.label ?? '', r.value ?? ''])
  return sha(JSON.stringify(['attrs', uk.conditionText ?? '', specs, dict.hash]))
}

const sameRuAuto = (a: RuAuto, b: RuAuto) =>
  a.nameMode === b.nameMode &&
  a.nameStamp === b.nameStamp &&
  a.attrsMode === b.attrsMode &&
  a.attrsStamp === b.attrsStamp

/** ru names of the category template keys, by category id (STAGE_RU_2). */
export type SpecLabelIndex = ReadonlyMap<number, ReadonlyMap<string, string>>

/** The ru key names of the product's own category, if any. */
export function specLabelsOf(
  index: SpecLabelIndex | null | undefined,
  doc: ProductLocaleDoc,
): ReadonlyMap<string, string> | undefined {
  const c = doc.category as number | { id?: number } | null | undefined
  const id = typeof c === 'number' ? c : c?.id
  return id == null ? undefined : index?.get(id)
}

/**
 * ru labels of «Характеристики категорії» (STAGE_RU_2, owner 20.12): the label
 * of a row = the ru name of its key in the category template. Values are never
 * touched; a key with no ru name keeps its label.
 */
export function planSpecLabels(
  uk: ProductLocaleDoc,
  ru: ProductLocaleDoc,
  labels: ReadonlyMap<string, string> | undefined,
): FieldChange[] {
  if (!labels?.size) return []
  const cur = new Map((ru.specValues ?? []).map((r) => [r.id ?? '', r]))
  const out: FieldChange[] = []
  for (const r of uk.specValues ?? []) {
    const to = r.key ? labels.get(r.key) : undefined
    if (!to) continue
    const from = cur.get(r.id ?? '')?.label ?? null
    if (from !== to) out.push({ field: `specValues.${r.id}.label`, from, to })
  }
  return out
}

export function planProductRu(
  uk: ProductLocaleDoc,
  ru: ProductLocaleDoc,
  dict: CompiledDict,
  specLabels?: ReadonlyMap<string, string>,
): ProductRuPlan {
  const from = readRuAuto(uk.ruAuto ?? ru.ruAuto)
  const to: RuAuto = { ...from }
  const changes: FieldChange[] = []
  const missing = new Set<string>()
  const add = (field: string, cur: string | null | undefined, src: string | null | undefined) => {
    if (!src) return false
    const t = translate(src, dict)
    t.missing.forEach((w) => missing.add(w))
    if ((cur ?? null) !== t.text) changes.push({ field, from: cur ?? null, to: t.text })
    return true
  }

  const manual = { name: from.nameMode === 'manual', attrs: from.attrsMode === 'manual' }
  let nameDue = false
  if (!manual.name && uk.name) {
    const stamp = nameStampOf(uk, dict)
    const before = changes.length
    add('name', ru.name, uk.name)
    nameDue = from.nameMode !== 'auto' || from.nameStamp !== stamp || changes.length > before
    to.nameMode = 'auto'
    to.nameStamp = stamp
  }
  let attrsDue = false
  if (!manual.attrs) {
    const stamp = attrsStampOf(uk, dict)
    const before = changes.length
    add('conditionText', ru.conditionText, uk.conditionText)
    const ruRows = new Map((ru.specs ?? []).map((r) => [r.id ?? '', r]))
    for (const r of uk.specs ?? []) {
      const cur = ruRows.get(r.id ?? '')
      add(`specs.${r.id}.label`, cur?.label, r.label)
      add(`specs.${r.id}.value`, cur?.value, r.value)
    }
    changes.push(...planSpecLabels(uk, ru, specLabels))
    attrsDue = from.attrsMode !== 'auto' || from.attrsStamp !== stamp || changes.length > before
    to.attrsMode = 'auto'
    to.attrsStamp = stamp
  }
  // A group that is not due keeps its marks; only due groups move to «авто».
  if (!nameDue) {
    to.nameMode = from.nameMode
    to.nameStamp = from.nameStamp
  }
  if (!attrsDue) {
    to.attrsMode = from.attrsMode
    to.attrsStamp = from.attrsStamp
  }
  return {
    id: uk.id,
    sku: uk.sku ?? '',
    nameDue,
    attrsDue,
    manual,
    changes,
    ruAuto: { from, to },
    missing: [...missing],
    write: changes.length > 0 || !sameRuAuto(from, to),
  }
}

/**
 * Data of a ru write (audit п. 7): every required localized field (name,
 * conditionText, specs / specValues label+value), array rows with the ids of the
 * uk document, the slug kept (shared, never rebuilt from the ru name). `set` —
 * field → value to write; every other field keeps its stored ru, or the uk value
 * where ru is empty (what the site shows anyway through the fallback).
 */
export function buildRuData(
  uk: ProductLocaleDoc,
  ru: ProductLocaleDoc,
  set: Map<string, string>,
  ruAuto: RuAuto,
): Record<string, unknown> {
  const pick = (field: string, cur: string | null | undefined, ukv: string | null | undefined) =>
    set.get(field) ?? (cur || ukv || '')
  const ruSpecs = new Map((ru.specs ?? []).map((r) => [r.id ?? '', r]))
  const ruValues = new Map((ru.specValues ?? []).map((r) => [r.id ?? '', r]))
  return {
    slug: uk.slug,
    name: pick('name', ru.name, uk.name),
    conditionText: pick('conditionText', ru.conditionText, uk.conditionText),
    specs: (uk.specs ?? []).map((r) => {
      const cur = ruSpecs.get(r.id ?? '')
      return {
        id: r.id,
        label: pick(`specs.${r.id}.label`, cur?.label, r.label),
        value: pick(`specs.${r.id}.value`, cur?.value, r.value),
      }
    }),
    specValues: (uk.specValues ?? []).map((r) => {
      const cur = ruValues.get(r.id ?? '')
      return {
        ...r,
        label: set.get(`specValues.${r.id}.label`) ?? (cur?.label || r.label),
        value: cur?.value || r.value,
      }
    }),
    ruAuto,
  }
}

/** The ru values a write must leave, to check them after it. */
export function ruValuesOf(doc: ProductLocaleDoc): Map<string, string | null> {
  const m = new Map<string, string | null>()
  m.set('name', doc.name ?? null)
  m.set('conditionText', doc.conditionText ?? null)
  for (const r of doc.specs ?? []) {
    m.set(`specs.${r.id}.label`, r.label ?? null)
    m.set(`specs.${r.id}.value`, r.value ?? null)
  }
  for (const r of doc.specValues ?? []) m.set(`specValues.${r.id}.label`, r.label ?? null)
  return m
}

/**
 * Hash of the uk document: every field as read in uk without fallback, except
 * what a ru write legitimately changes (`updatedAt`, the ru marks).
 */
export function ukHash(doc: Record<string, unknown>): string {
  const rest: Record<string, unknown> = { ...doc }
  delete rest.updatedAt
  delete rest.ruAuto
  return createHash('sha256').update(stableJson(rest), 'utf8').digest('hex')
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']'
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return (
      '{' +
      Object.keys(o)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stableJson(o[k]))
        .join(',') +
      '}'
    )
  }
  return JSON.stringify(v ?? null)
}

/** Latin / digit tokens of a name, case-insensitive, order-insensitive. */
export function latinDigitTokens(s: string | null | undefined): string {
  const out: string[] = []
  for (const m of (s ?? '').matchAll(/[\p{L}\p{N}]+(?:[-./][\p{L}\p{N}]+)*/gu)) {
    if (/[A-Za-z0-9]/.test(m[0])) out.push(m[0].toLowerCase())
  }
  return out.sort().join(' ')
}
