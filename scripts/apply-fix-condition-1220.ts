import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { getPayload, type Payload, type PayloadRequest } from 'payload'

import { loadDictionary, loadProducts } from '../src/lib/ru/apply'
import { productTermIndex, type DictRowWithId } from '../src/lib/ru/dictionary-auto'
import {
  FIX_1220,
  planConditionFix,
  planDictionaryRemoval,
  type ConditionChange,
} from '../src/lib/ru/fix-condition-1220'
import { openJournal, readJournal } from '../src/lib/ru/journal'
import { withRuLock } from '../src/lib/ru/lock'
import { assertTransactionOpen } from '../src/lib/ru/transaction'
import { ukHash, type ProductLocaleDoc } from '../src/lib/ru/products'
import config from '../src/payload.config'

/**
 * `pnpm apply:fix-condition-1220 [--write | --revert=<журнал>]` (STAGE_RU_2 step
 * 4, owner 20.12) — the one write of uk in the ru work: uk conditionText of six
 * SKUs «Перевіренний Насос топливный …» → «Перевірений», only when the text
 * still starts with «Перевіренний» (else a plan line). Nothing else of the
 * product, no ru (ru-auto picks the new uk up by its stamp). Then «Словник
 * перекладу»: the rows «высокого», «давления», «топливный», «перевіренний» go
 * when unpublished, with no translation and the word gone from the uk texts of
 * products (checked after the fix); else a plan line.
 *
 * Default — the plan. `--write` — one transaction per product (uk except
 * conditionText and the whole ru the same after the write, else rollback and
 * STOP); journal «було → стало» incl. the removed rows; web cache reset.
 * `--revert=<file>` — conditionText back where it is still «Перевірений»; the
 * removed rows back where the term is not in the dictionary. Worker container.
 */
const TAG = '[apply:fix-condition-1220]'
const log = (m: string) => console.log(`${TAG} ${m}`)
const COMMAND = 'apply-fix-condition-1220'

type CondEntry = { kind: 'condition' } & ConditionChange
type DictEntry = {
  kind: 'dict'
  term: string
  replacement: string | null
  published: boolean
  productCount: number | null
}
type Entry = CondEntry | DictEntry

type Req = Partial<PayloadRequest>

const readOne = async (payload: Payload, id: number, locale: 'uk' | 'ru', req: Req) =>
  (await payload.findByID({
    collection: 'products',
    id,
    locale,
    fallbackLocale: false,
    depth: 0,
    overrideAccess: true,
    disableErrors: true,
    req,
  })) as unknown as ProductLocaleDoc | null

const withoutCondition = (d: ProductLocaleDoc) => ukHash({ ...d, conditionText: null })

/** uk conditionText of one product `from` → `to`; everything else checked unchanged. */
async function setCondition(
  payload: Payload,
  c: { id: number; from: string; to: string; expectPrefix?: string },
): Promise<'written' | 'skip' | string> {
  const transactionID = await payload.db.beginTransaction()
  if (!transactionID) throw new Error('the database adapter gave no transaction')
  const req: Req = { transactionID }
  try {
    const uk1 = await readOne(payload, c.id, 'uk', req)
    const ru1 = await readOne(payload, c.id, 'ru', req)
    const now = uk1?.conditionText ?? ''
    const ok = c.expectPrefix ? now.startsWith(c.expectPrefix) : now === c.from
    if (!uk1 || !ru1 || !ok) {
      await payload.db.rollbackTransaction(transactionID)
      return 'skip'
    }
    await payload.update({
      collection: 'products',
      id: c.id,
      locale: 'uk',
      data: { conditionText: c.to },
      depth: 0,
      overrideAccess: true,
      req,
    })
    assertTransactionOpen(req, transactionID)
    const uk2 = await readOne(payload, c.id, 'uk', req)
    const ru2 = await readOne(payload, c.id, 'ru', req)
    const why =
      !uk2 || !ru2
        ? 'product gone'
        : uk2.conditionText !== c.to
          ? 'conditionText not written as planned'
          : withoutCondition(uk2) !== withoutCondition(uk1)
            ? 'other uk fields changed'
            : ukHash(ru2) !== ukHash(ru1)
              ? 'ru changed'
              : null
    if (why) {
      await payload.db.rollbackTransaction(transactionID)
      return `#${c.id}: ${why} — rolled back`
    }
    await payload.db.commitTransaction(transactionID)
    return 'written'
  } catch (err) {
    await payload.db.rollbackTransaction(transactionID).catch(() => undefined)
    return `#${c.id}: ${err instanceof Error ? err.message : String(err)}`
  }
}

async function plan(payload: Payload) {
  const uk = await loadProducts(payload, 'uk')
  const cond = planConditionFix(uk)
  // The dictionary is judged on the uk texts as they will be after the fix.
  const fixed = new Map(cond.changes.map((c) => [c.id, c.to]))
  const index = uk.map((u) =>
    productTermIndex([
      u.name,
      fixed.get(u.id) ?? u.conditionText,
      ...(u.specs ?? []).flatMap((r) => [r.label, r.value]),
    ]),
  )
  const { rows } = await loadDictionary(payload)
  const dict = planDictionaryRemoval(rows as DictRowWithId[], index)
  return { cond, dict }
}

function printPlan(p: Awaited<ReturnType<typeof plan>>) {
  log(`conditionText to fix: ${p.cond.changes.length} of ${FIX_1220.skus.length}`)
  for (const c of p.cond.changes) log(`  ${c.sku}: «${c.from.slice(0, 70)}…» → «${c.to}»`)
  for (const s of p.cond.skipped) log(`  skip ${s.sku}: ${s.reason}`)
  log(`dictionary rows to remove: ${p.dict.remove.length} of ${FIX_1220.terms.length}`)
  for (const r of p.dict.remove) log(`  «${r.term}»`)
  for (const s of p.dict.skipped) log(`  skip «${s.term}»: ${s.reason}`)
}

async function write(payload: Payload): Promise<number> {
  const before = await plan(payload)
  printPlan(before)
  if (!before.cond.changes.length && !before.dict.remove.length) {
    log('nothing to do')
    return 0
  }
  const journal = await openJournal(COMMAND)
  let written = 0
  for (const c of before.cond.changes) {
    const r = await setCondition(payload, { ...c, expectPrefix: FIX_1220.prefix })
    if (r === 'written') {
      written++
      await journal.add({ kind: 'condition', ...c } satisfies CondEntry)
    } else if (r !== 'skip') {
      log(`STOP ${c.sku} ${r}; written before: ${written}; journal: ${journal.file}`)
      if (written) await revalidateWebAfterScript('apply:fix-condition-1220')
      return 1
    }
  }
  // Re-planned on the base as it is now (after the fix).
  const after = await plan(payload)
  let removed = 0
  for (const r of after.dict.remove) {
    await payload.delete({ collection: 'ru-dictionary', id: r.id, overrideAccess: true })
    removed++
    await journal.add({
      kind: 'dict',
      term: String(r.term),
      replacement: r.replacement ?? null,
      published: !!r.published,
      productCount: (r.productCount as number | null | undefined) ?? null,
    } satisfies DictEntry)
  }
  for (const s of after.dict.skipped) log(`  dictionary kept «${s.term}»: ${s.reason}`)
  log(
    `written: conditionText ${written}, dictionary rows removed ${removed}; journal: ${journal.file}`,
  )
  if (written || removed) await revalidateWebAfterScript('apply:fix-condition-1220')
  return 0
}

async function revert(payload: Payload, file: string): Promise<number> {
  const { command, entries } = await readJournal<Entry>(file)
  if (command !== COMMAND) throw new Error(`not an apply:fix-condition-1220 journal: ${command}`)
  const journal = await openJournal(`${COMMAND}-revert`)
  let back = 0
  for (const e of [...entries].reverse()) {
    if (e.kind === 'dict') {
      const have = await payload.find({
        collection: 'ru-dictionary',
        where: { term: { equals: e.term } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      if (have.docs.length) {
        log(`  «${e.term}» is in the dictionary again — kept as it is`)
        continue
      }
      await payload.create({
        collection: 'ru-dictionary',
        data: {
          term: e.term,
          replacement: e.replacement,
          published: e.published,
          productCount: e.productCount,
        },
        depth: 0,
        overrideAccess: true,
      })
      back++
      await journal.add(e)
    } else {
      const r = await setCondition(payload, { id: e.id, from: e.to, to: e.from })
      if (r === 'written') {
        back++
        await journal.add({ ...e, from: e.to, to: e.from })
      } else if (r === 'skip') log(`  ${e.sku}: changed since — kept as it is`)
      else {
        log(`STOP ${e.sku} ${r}`)
        return 1
      }
    }
  }
  log(`revert: ${back} back; journal: ${journal.file}`)
  if (back) await revalidateWebAfterScript('apply:fix-condition-1220')
  return 0
}

async function main(): Promise<number> {
  const payload = await getPayload({ config })
  const doWrite = process.argv.includes('--write')
  const rev = process.argv.find((a) => a.startsWith('--revert='))?.slice('--revert='.length)
  if (!doWrite && !rev) {
    printPlan(await plan(payload))
    log('plan only: nothing written. Re-run with --write to apply.')
    return 0
  }
  // The same lock as «ru-auto»: it must not add the words back mid-run.
  const r = await withRuLock(payload, () => (rev ? revert(payload, rev) : write(payload)))
  if (!r.ok) {
    log('busy: the worker job «ru-auto» (or a ru command) is running — try again in a few minutes')
    return 1
  }
  return r.value
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
