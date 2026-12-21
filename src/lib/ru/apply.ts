import type { Payload, PayloadRequest } from 'payload'
import type { Pool } from 'pg'

import { RU_SYSTEM_WRITE } from './context'
import {
  buildRuData,
  planProductRu,
  planSpecLabels,
  readRuAuto,
  ruValuesOf,
  specLabelsOf,
  ukHash,
  type FieldChange,
  type ProductLocaleDoc,
  type ProductRuPlan,
  type RuAuto,
  type SpecLabelIndex,
} from './products'
import { assertTransactionOpen } from './transaction'
import { compileDict, type CompiledDict, type DictRow } from './translate'

/**
 * Database side of the ru products write (STAGE_RU_1, owner 20.12). Every
 * product is ONE Payload transaction: read uk (hash) and ru → write ru (system
 * flag in `context`) → read uk again → compare; uk moved → rollback, nothing of
 * the product is kept. Shared by `apply:ru-products` and the worker job.
 * Cache reset is the caller's job, after the commits.
 */

const COLLECTION = 'products' as const

export async function loadDictionary(
  payload: Payload,
): Promise<{ dict: CompiledDict; rows: DictRow[] }> {
  const res = await payload.find({
    collection: 'ru-dictionary',
    depth: 0,
    limit: 0,
    pagination: false,
    overrideAccess: true,
  })
  const rows = res.docs as DictRow[]
  return { dict: compileDict(rows), rows }
}

/**
 * ru names of the category template keys (STAGE_RU_2): category id → key →
 * ru name, read without fallback (an untranslated name is simply absent).
 */
export async function loadSpecLabels(payload: Payload): Promise<SpecLabelIndex> {
  const res = await payload.find({
    collection: 'categories',
    locale: 'ru',
    fallbackLocale: false,
    depth: 0,
    limit: 0,
    pagination: false,
    overrideAccess: true,
  })
  const index = new Map<number, Map<string, string>>()
  for (const c of res.docs) {
    const m = new Map<string, string>()
    for (const s of c.specTemplate ?? []) if (s.key && s.name) m.set(s.key, s.name)
    index.set(c.id, m)
  }
  return index
}

/** Every product in one locale, raw (no fallback). */
export async function loadProducts(
  payload: Payload,
  locale: 'uk' | 'ru',
): Promise<ProductLocaleDoc[]> {
  const res = await payload.find({
    collection: COLLECTION,
    locale,
    fallbackLocale: false,
    depth: 0,
    limit: 0,
    pagination: false,
    overrideAccess: true,
    sort: 'id',
  })
  return res.docs as unknown as ProductLocaleDoc[]
}

async function readOne(
  payload: Payload,
  id: number,
  locale: 'uk' | 'ru',
  req: Partial<PayloadRequest>,
): Promise<ProductLocaleDoc | null> {
  return (await payload.findByID({
    collection: COLLECTION,
    id,
    locale,
    fallbackLocale: false,
    depth: 0,
    overrideAccess: true,
    disableErrors: true,
    req,
  })) as unknown as ProductLocaleDoc | null
}

export type JournalEntry = {
  id: number
  sku: string
  changes: FieldChange[]
  ruAuto: { from: RuAuto; to: RuAuto }
}

export type WriteResult =
  | { status: 'written'; plan: ProductRuPlan; entry: JournalEntry }
  | { status: 'same' }
  | { status: 'gone' }
  | { status: 'uk-changed'; error: string }
  | { status: 'error'; error: string }

type Hooks = {
  /** Test only: runs inside the transaction right after the ru write. */
  afterWrite?: (req: Partial<PayloadRequest>) => Promise<void>
}

type Decide = (
  uk: ProductLocaleDoc,
  ru: ProductLocaleDoc,
) => { set: Map<string, string>; ruAuto: RuAuto; entry: JournalEntry; plan?: ProductRuPlan } | null

/** One product, one transaction: read → decide → write ru → re-read uk → commit or rollback. */
async function inTransaction(
  payload: Payload,
  id: number,
  decide: Decide,
  hooks: Hooks = {},
): Promise<WriteResult> {
  const transactionID = await payload.db.beginTransaction()
  if (!transactionID) throw new Error('the database adapter gave no transaction')
  const req: Partial<PayloadRequest> = { transactionID, context: { [RU_SYSTEM_WRITE]: true } }
  try {
    const uk1 = await readOne(payload, id, 'uk', req)
    const ru1 = await readOne(payload, id, 'ru', req)
    if (!uk1 || !ru1) {
      await payload.db.rollbackTransaction(transactionID)
      return { status: 'gone' }
    }
    const before = ukHash(uk1)
    const d = decide(uk1, ru1)
    if (!d) {
      await payload.db.rollbackTransaction(transactionID)
      return { status: 'same' }
    }
    await payload.update({
      collection: COLLECTION,
      id,
      locale: 'ru',
      data: buildRuData(uk1, ru1, d.set, d.ruAuto),
      depth: 0,
      overrideAccess: true,
      context: { [RU_SYSTEM_WRITE]: true },
      req,
    })
    assertTransactionOpen(req, transactionID)
    await hooks.afterWrite?.(req)
    const uk2 = await readOne(payload, id, 'uk', req)
    if (!uk2 || ukHash(uk2) !== before) {
      await payload.db.rollbackTransaction(transactionID)
      return {
        status: 'uk-changed',
        error: `uk of product #${id} changed by the ru write — rolled back`,
      }
    }
    const ru2 = await readOne(payload, id, 'ru', req)
    const got = ru2 ? ruValuesOf(ru2) : new Map<string, string | null>()
    for (const [field, value] of d.set) {
      if (got.get(field) !== value) {
        await payload.db.rollbackTransaction(transactionID)
        return {
          status: 'error',
          error: `ru ${field} of #${id} not written as planned — rolled back`,
        }
      }
    }
    await payload.db.commitTransaction(transactionID)
    return { status: 'written', plan: d.plan as ProductRuPlan, entry: d.entry }
  } catch (err) {
    await payload.db.rollbackTransaction(transactionID).catch(() => undefined)
    return { status: 'error', error: err instanceof Error ? err.message : String(err) }
  }
}

/** ru = translation of uk for the due groups of one product (re-planned inside the transaction). */
export function writeProductRu(
  payload: Payload,
  id: number,
  dict: CompiledDict,
  hooks?: Hooks,
  specLabels?: SpecLabelIndex,
): Promise<WriteResult> {
  return inTransaction(
    payload,
    id,
    (uk, ru) => {
      const plan = planProductRu(uk, ru, dict, specLabelsOf(specLabels, uk))
      if (!plan.write) return null
      return {
        set: new Map(plan.changes.map((c) => [c.field, c.to])),
        ruAuto: plan.ruAuto.to,
        entry: { id: plan.id, sku: plan.sku, changes: plan.changes, ruAuto: plan.ruAuto },
        plan,
      }
    },
    hooks,
  )
}

/**
 * Only the ru labels of «Характеристики категорії» (STAGE_RU_2, `apply:ru-content`):
 * label = ru name of the key in the product's category template; values, the
 * other fields and the marks stay. A «вручну» condition+specs group is kept.
 */
export function writeProductSpecLabels(
  payload: Payload,
  id: number,
  specLabels: SpecLabelIndex,
): Promise<WriteResult> {
  return inTransaction(payload, id, (uk, ru) => {
    const cur = readRuAuto(uk.ruAuto ?? ru.ruAuto)
    if (cur.attrsMode === 'manual') return null
    const changes = planSpecLabels(uk, ru, specLabelsOf(specLabels, uk))
    if (!changes.length) return null
    return {
      set: new Map(changes.map((c) => [c.field, c.to])),
      ruAuto: cur,
      entry: { id: uk.id, sku: uk.sku ?? '', changes, ruAuto: { from: cur, to: cur } },
    }
  })
}

/**
 * Marks only (STAGE_RU_4, owner 21.12): a plan with no ru change but moved
 * marks (`marksOnly`) updates the four non-localized `ru_auto_*` columns of
 * `products` — no Payload update, so no product hooks (KeyCRM / Prom / cache),
 * no `updatedAt`, no locale rows touched. Applied only while the marks are
 * still those the plan saw (a person marking «вручну» meanwhile wins).
 * Returns true when the row was updated.
 */
export async function writeProductMarks(
  payload: Payload,
  id: number,
  from: RuAuto,
  to: RuAuto,
): Promise<boolean> {
  const pool = (payload.db as unknown as { pool: Pool }).pool
  const r = await pool.query(
    `UPDATE products SET
       ru_auto_name_mode = $2::enum_products_ru_auto_name_mode,
       ru_auto_name_stamp = $3,
       ru_auto_attrs_mode = $4::enum_products_ru_auto_attrs_mode,
       ru_auto_attrs_stamp = $5
     WHERE id = $1
       AND ru_auto_name_mode IS NOT DISTINCT FROM $6::enum_products_ru_auto_name_mode
       AND ru_auto_name_stamp IS NOT DISTINCT FROM $7
       AND ru_auto_attrs_mode IS NOT DISTINCT FROM $8::enum_products_ru_auto_attrs_mode
       AND ru_auto_attrs_stamp IS NOT DISTINCT FROM $9`,
    [
      id,
      to.nameMode,
      to.nameStamp,
      to.attrsMode,
      to.attrsStamp,
      from.nameMode,
      from.nameStamp,
      from.attrsMode,
      from.attrsStamp,
    ],
  )
  return (r.rowCount ?? 0) > 0
}

const sameAuto = (a: RuAuto, b: RuAuto) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Back to «було» where the value is still «стало» (a later edit wins). A
 * «було» of an empty ru becomes the uk value — what the site showed through the
 * fallback; Payload refuses an empty required field.
 */
export function revertProductRu(payload: Payload, e: JournalEntry): Promise<WriteResult> {
  return inTransaction(payload, e.id, (uk, ru) => {
    const now = ruValuesOf(ru)
    const ukNow = ruValuesOf(uk)
    const set = new Map<string, string>()
    const changes: FieldChange[] = []
    for (const c of e.changes) {
      if (now.get(c.field) !== c.to) continue
      const back = c.from ?? ukNow.get(c.field) ?? null
      if (back == null) continue
      set.set(c.field, back)
      changes.push({ field: c.field, from: c.to, to: back })
    }
    const cur = readRuAuto(uk.ruAuto)
    const ruAuto = sameAuto(cur, e.ruAuto.to) ? e.ruAuto.from : cur
    if (!set.size && sameAuto(ruAuto, cur)) return null
    return {
      set,
      ruAuto,
      entry: { id: e.id, sku: e.sku, changes, ruAuto: { from: cur, to: ruAuto } },
    }
  })
}
