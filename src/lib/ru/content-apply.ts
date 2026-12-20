import type { Payload, PayloadRequest } from 'payload'

import {
  buildLocaleData,
  deepEqual,
  getAt,
  planContentDoc,
  planContentRevert,
  targetLabel,
  type ContentChange,
  type ContentDocFile,
  type ContentDocPlan,
  type ContentTarget,
  type FieldLike,
} from './content'
import { RU_SYSTEM_WRITE } from './context'
import { ukHash } from './products'

/**
 * Database side of `apply:ru-content` (STAGE_RU_2, owner 20.12). Every document
 * (page, category, pickup point, vacancy, or a global) is ONE Payload
 * transaction: read uk (hash) and ru → write ru (system flag in `context`) →
 * read uk again → compare; uk moved → rollback, nothing of the document is
 * kept. The cache reset is the caller's job, after the commits (the
 * revalidation hooks are no-ops outside Next).
 */

type Doc = Record<string, unknown>

/**
 * Hash of the uk document. A global that was never saved (`seo` on prod: its
 * values are the code defaults) gets its row — id, createdAt, globalType — with
 * the first ru write; those are not uk content and are left out.
 */
export function contentUkHash(doc: Doc): string {
  const rest: Doc = { ...doc }
  delete rest.id
  delete rest.createdAt
  delete rest.globalType
  return ukHash(rest)
}
type Req = Partial<PayloadRequest>

export function fieldsOf(payload: Payload, t: ContentTarget): FieldLike[] {
  if (t.global) {
    const g = payload.globals.config.find((x) => x.slug === t.global)
    if (!g) throw new Error(`no global «${t.global}»`)
    return g.flattenedFields as unknown as FieldLike[]
  }
  const c = payload.collections[t.collection as 'pages']
  if (!c) throw new Error(`no collection «${t.collection}»`)
  return c.config.flattenedFields as unknown as FieldLike[]
}

/** One document in one locale, raw (no fallback); null when it is not there. */
export async function readContentDoc(
  payload: Payload,
  t: ContentTarget,
  locale: 'uk' | 'ru',
  req?: Req,
): Promise<Doc | null> {
  if (t.global) {
    return (await payload.findGlobal({
      slug: t.global as 'settings',
      locale,
      fallbackLocale: false,
      depth: 0,
      overrideAccess: true,
      req,
    })) as unknown as Doc
  }
  const doc = (await payload.findByID({
    collection: t.collection as 'pages',
    id: t.id as number,
    locale,
    fallbackLocale: false,
    depth: 0,
    overrideAccess: true,
    disableErrors: true,
    req,
  })) as unknown as Doc | null
  // Addressed by id; the slug guards against a different document under that id.
  if (doc && t.slug && doc.slug !== t.slug) return null
  return doc
}

export type ContentJournalEntry = {
  kind: 'content'
  target: ContentTarget
  changes: ContentChange[]
}

export type ContentWriteResult =
  | { status: 'written'; entry: ContentJournalEntry; plan?: ContentDocPlan }
  | { status: 'same'; plan?: ContentDocPlan }
  | { status: 'gone' }
  | { status: 'uk-changed'; error: string }
  | { status: 'error'; error: string }

type Decide = (
  uk: Doc,
  ru: Doc,
) =>
  | { set: Map<string, unknown>; changes: ContentChange[]; plan?: ContentDocPlan }
  | { none: ContentDocPlan | undefined }

type Hooks = {
  /** Test only: runs inside the transaction right after the ru write. */
  afterWrite?: (req: Req) => Promise<void>
}

async function inTransaction(
  payload: Payload,
  t: ContentTarget,
  decide: Decide,
  hooks: Hooks = {},
): Promise<ContentWriteResult> {
  const transactionID = await payload.db.beginTransaction()
  if (!transactionID) throw new Error('the database adapter gave no transaction')
  const context = { [RU_SYSTEM_WRITE]: true }
  const req: Req = { transactionID, context }
  try {
    const uk1 = await readContentDoc(payload, t, 'uk', req)
    const ru1 = await readContentDoc(payload, t, 'ru', req)
    if (!uk1 || !ru1) {
      await payload.db.rollbackTransaction(transactionID)
      return { status: 'gone' }
    }
    const before = contentUkHash(uk1)
    const d = decide(uk1, ru1)
    if ('none' in d) {
      await payload.db.rollbackTransaction(transactionID)
      return { status: 'same', plan: d.none }
    }
    const expect = new Map<string, unknown>()
    const data = buildLocaleData(fieldsOf(payload, t), uk1, ru1, d.set, expect)
    if (t.global) {
      await payload.updateGlobal({
        slug: t.global as 'settings',
        locale: 'ru',
        data: data as never,
        depth: 0,
        overrideAccess: true,
        context,
        req,
      })
    } else {
      await payload.update({
        collection: t.collection as 'pages',
        id: t.id as number,
        locale: 'ru',
        data: data as never,
        depth: 0,
        overrideAccess: true,
        context,
        req,
      })
    }
    // Payload rolls the transaction back itself on an error and drops the id from
    // `req` — anything after that would run outside it (auto-commit).
    if (req.transactionID !== transactionID)
      throw new Error('the transaction was closed by Payload')
    await hooks.afterWrite?.(req)
    const uk2 = await readContentDoc(payload, t, 'uk', req)
    if (!uk2 || contentUkHash(uk2) !== before) {
      await payload.db.rollbackTransaction(transactionID)
      return {
        status: 'uk-changed',
        error: `uk of ${targetLabel(t)} changed by the ru write — rolled back`,
      }
    }
    const ru2 = await readContentDoc(payload, t, 'ru', req)
    for (const [path, value] of expect) {
      if (!deepEqual(getAt(ru2, path), value)) {
        await payload.db.rollbackTransaction(transactionID)
        return {
          status: 'error',
          error: `ru ${path} of ${targetLabel(t)} not written as planned — rolled back`,
        }
      }
    }
    await payload.db.commitTransaction(transactionID)
    const changes = d.changes.map((c) => ({ ...c, to: expect.get(c.path) ?? c.to }))
    return { status: 'written', entry: { kind: 'content', target: t, changes }, plan: d.plan }
  } catch (err) {
    await payload.db.rollbackTransaction(transactionID).catch(() => undefined)
    return { status: 'error', error: err instanceof Error ? err.message : String(err) }
  }
}

/** ru of one document from its translation file entry (re-planned inside the transaction). */
export function writeContentDoc(
  payload: Payload,
  file: ContentDocFile,
  hooks?: Hooks,
): Promise<ContentWriteResult> {
  return inTransaction(
    payload,
    file.target,
    (uk, ru) => {
      const plan = planContentDoc(file, uk, ru)
      if (!plan.changes.length) return { none: plan }
      return {
        set: new Map(plan.changes.map((c) => [c.path, c.to])),
        changes: plan.changes,
        plan,
      }
    },
    hooks,
  )
}

/**
 * Back to «було» where the value is still «стало» (a later edit wins). An empty
 * «було» of a required field becomes the uk value — Payload and the database
 * refuse an empty required ru; the site showed uk there through the fallback.
 */
export function revertContentDoc(
  payload: Payload,
  e: ContentJournalEntry,
): Promise<ContentWriteResult> {
  return inTransaction(payload, e.target, (_uk, ru) => {
    const r = planContentRevert(e.changes, ru)
    return r.set.size ? r : { none: undefined }
  })
}
