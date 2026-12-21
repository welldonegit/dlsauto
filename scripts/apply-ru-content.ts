import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { readdirSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { getPayload } from 'payload'

import {
  loadProducts,
  loadSpecLabels,
  revertProductRu,
  writeProductSpecLabels,
  type JournalEntry,
} from '../src/lib/ru/apply'
import { LEGAL_PAGES, legalRuFields } from '../src/lib/legal/pages'
import {
  getAt,
  planContentDoc,
  plainText,
  targetLabel,
  type ContentDocFile,
  type ContentDocPlan,
} from '../src/lib/ru/content'
import {
  readContentDoc,
  revertContentDoc,
  writeContentDoc,
  type ContentJournalEntry,
} from '../src/lib/ru/content-apply'
import { journalDir, openJournal, readJournal } from '../src/lib/ru/journal'
import { withRuLock } from '../src/lib/ru/lock'
import { planSpecLabels, readRuAuto, specLabelsOf, type FieldChange } from '../src/lib/ru/products'
import config from '../src/payload.config'

/**
 * `pnpm apply:ru-content [--write | --revert=<журнал>]` (STAGE_RU_2 step 2,
 * owner 20.12) — ru of the admin texts from `scripts/seed/ru/content/*.json`:
 * pages, settings, seo, categories, pickup points, vacancies, vacanciesPage,
 * part types (`part-types.json`, STAGE_RU_3: 107 names; an empty ru shows uk),
 * media alt (`media.json`, STAGE_RU_5B: three photos of home / «Про компанію», prod ids),
 * and the four legal pages from `scripts/seed/legal/*.ru.md` (links → /ru/…);
 * then the ru labels of «Характеристики категорії» of products = the ru names
 * of the category template keys (values untouched; «вручну» kept).
 *
 * Default — the plan: per document fields to write / already there / skipped;
 * a field whose uk on the site is no longer the uk of the file is skipped and
 * listed «нужен новый перевод». File `ru-content-plan-*.csv` (address, uk, ru
 * now, ru new) in `${IMPORT_DIR}/ru-journal/` for the owner to check.
 * `--write` — one Payload transaction per document / product (uk hash before
 * and after; moved → rollback and STOP); uk is never written; journal «було →
 * стало»; web cache reset at the end. A repeated run does nothing.
 * `--revert=<file>` — back to «було» where the value is still «стало». Run it in
 * the worker container.
 */
const TAG = '[apply:ru-content]'
const log = (m: string) => console.log(`${TAG} ${m}`)
const CONTENT_DIR = path.join('scripts', 'seed', 'ru', 'content')

type ProductEntry = JournalEntry & { kind: 'product' }
type Entry = ContentJournalEntry | ProductEntry

function csv(rows: unknown[][]): string {
  const cell = (v: unknown) => {
    const s = v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v)
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  return rows.map((r) => r.map(cell).join(',')).join('\n') + '\n'
}

function tsName(): string {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
}

/**
 * The four legal pages (step 3): ru from `scripts/seed/legal/*.ru.md`, uk check
 * against the uk `.md` (the source of `seed:legal`). Addressed by slug: the id
 * and the row id of the text block are read from the site.
 */
async function legalDocs(
  payload: Awaited<ReturnType<typeof getPayload>>,
): Promise<ContentDocFile[]> {
  const out: ContentDocFile[] = []
  for (const src of LEGAL_PAGES) {
    const r = await payload.find({
      collection: 'pages',
      where: { slug: { equals: src.slug } },
      locale: 'uk',
      fallbackLocale: false,
      depth: 0,
      limit: 1,
      pagination: false,
      overrideAccess: true,
    })
    const doc = r.docs[0]
    const block = (doc?.layout ?? []).find((b) => b.blockType === 'richText')
    if (!doc || !block?.id) {
      log(`! /${src.slug}: page or its text block not found — legal ru skipped`)
      continue
    }
    out.push({
      target: { collection: 'pages', id: doc.id, slug: src.slug },
      fields: legalRuFields(src, block.id),
    })
  }
  return out
}

function loadFiles(root = process.cwd()): ContentDocFile[] {
  const dir = path.join(root, CONTENT_DIR)
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .flatMap((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as ContentDocFile[])
}

async function revert(file: string): Promise<number> {
  const payload = await getPayload({ config })
  const { command, entries } = await readJournal<Entry>(file)
  if (command !== 'apply-ru-content') throw new Error(`not an apply:ru-content journal: ${command}`)
  const journal = await openJournal('apply-ru-content-revert')
  let back = 0
  let same = 0
  // Last written first: products, then the documents.
  for (const e of [...entries].reverse()) {
    const r =
      e.kind === 'content' ? await revertContentDoc(payload, e) : await revertProductRu(payload, e)
    const label = e.kind === 'content' ? targetLabel(e.target) : `${e.sku} (#${e.id})`
    if (r.status === 'written') {
      back++
      await journal.add(e.kind === 'content' ? r.entry : { kind: 'product', ...r.entry })
    } else if (r.status === 'same' || r.status === 'gone') same++
    else {
      log(`! ${label}: ${r.error}`)
      if (r.status === 'uk-changed') return 1
    }
  }
  log(`revert: ${back} documents/products back, ${same} unchanged since; journal: ${journal.file}`)
  if (back) await revalidateWebAfterScript('apply:ru-content')
  return 0
}

async function run(write: boolean): Promise<number> {
  const payload = await getPayload({ config })
  const files = [...loadFiles(), ...(await legalDocs(payload))]

  // ---- plan: documents
  const plans: ContentDocPlan[] = []
  const rows: unknown[][] = [['address', 'action', 'uk', 'ru now', 'ru new']]
  const stale: string[] = []
  for (const f of files) {
    const [uk, ru] = await Promise.all([
      readContentDoc(payload, f.target, 'uk'),
      readContentDoc(payload, f.target, 'ru'),
    ])
    const label = targetLabel(f.target)
    if (!uk || !ru) {
      log(`! ${label}: not found — skipped (${f.fields.length} fields)`)
      for (const x of f.fields)
        rows.push([`${label} ${x.path}`, 'document not found', x.uk, '', x.ru])
      continue
    }
    const p = planContentDoc(f, uk, ru)
    plans.push(p)
    const changed = new Set(p.changes.map((c) => c.path))
    const skipped = new Map(p.skipped.map((s) => [s.path, s]))
    for (const x of f.fields) {
      const s = skipped.get(x.path)
      const action = s
        ? s.reason === 'uk-changed'
          ? 'нужен новый перевод'
          : 'placeholders differ'
        : changed.has(x.path)
          ? 'write'
          : 'same'
      rows.push([
        `${label} ${x.path}`,
        action,
        plainText(s ? s.ukNow : x.uk),
        plainText(getAt(ru, x.path)),
        plainText(x.ru),
      ])
      if (s)
        stale.push(
          `${label} ${x.path}: ${action} (uk now: «${plainText(s.ukNow).slice(0, 80) || '—'}»)`,
        )
    }
    log(`${label}: write ${p.changes.length}, already there ${p.same}, skipped ${p.skipped.length}`)
  }

  // ---- plan: «Характеристики категорії» of products. The ru key names are the
  // ones in the base overlaid with what this run writes into the categories.
  const labels = await loadSpecLabels(payload)
  const planned = new Map(labels as Map<number, Map<string, string>>)
  for (const p of plans) {
    if (p.target.collection !== 'categories') continue
    const ukCat = await readContentDoc(payload, p.target, 'uk')
    const m = new Map(planned.get(p.target.id as number) ?? [])
    for (const c of p.changes) {
      const hit = c.path.match(/^specTemplate\.([^.]+)\.name$/)
      const key = hit ? getAt(ukCat, `specTemplate.${hit[1]}.key`) : null
      if (typeof key === 'string' && typeof c.to === 'string') m.set(key, c.to)
    }
    planned.set(p.target.id as number, m)
  }
  const [ukP, ruP] = await Promise.all([loadProducts(payload, 'uk'), loadProducts(payload, 'ru')])
  const ruById = new Map(ruP.map((d) => [d.id, d]))
  const productPlans: { id: number; sku: string; changes: FieldChange[] }[] = []
  let manual = 0
  for (const u of ukP) {
    const r = ruById.get(u.id) ?? { id: u.id }
    const changes = planSpecLabels(u, r, specLabelsOf(planned, u))
    if (!changes.length) continue
    if (readRuAuto(u.ruAuto).attrsMode === 'manual') {
      manual++
      continue
    }
    productPlans.push({ id: u.id, sku: u.sku ?? '', changes })
    for (const c of changes) {
      const ukLabel = getAt(u.specValues, `${c.field.split('.')[1]}.label`)
      rows.push([`products/${u.id}:${u.sku} ${c.field}`, 'write', ukLabel, c.from, c.to])
    }
  }

  const fields = plans.reduce((n, p) => n + p.changes.length, 0)
  log(
    `documents: ${plans.length}; fields to write: ${fields}; «нужен новый перевод»: ${stale.length}`,
  )
  for (const s of stale) log(`  ${s}`)
  log(
    `products, ru labels of «Характеристики категорії»: ${productPlans.length} (${productPlans.reduce((n, p) => n + p.changes.length, 0)} rows); kept «вручну»: ${manual}`,
  )
  const dir = journalDir()
  await mkdir(dir, { recursive: true, mode: 0o750 })
  const planFile = path.join(dir, `ru-content-plan-${tsName()}.csv`)
  await writeFile(planFile, csv(rows), 'utf8')
  log(`plan file: ${planFile}`)

  if (!write) {
    log('plan only: nothing written. Re-run with --write to apply.')
    return 0
  }
  if (!fields && !productPlans.length) {
    log('nothing to do')
    return 0
  }

  // ---- write
  const journal = await openJournal('apply-ru-content')
  let written = 0
  let errors = 0
  const stop = async (what: string, error: string) => {
    log(`STOP ${what}: ${error}`)
    log(`written before the stop: ${written}; journal: ${journal.file}`)
    if (written) await revalidateWebAfterScript('apply:ru-content')
    return 1
  }
  for (const f of files) {
    const r = await writeContentDoc(payload, f)
    const label = targetLabel(f.target)
    if (r.status === 'written') {
      written++
      await journal.add(r.entry)
    } else if (r.status === 'uk-changed') return stop(label, r.error)
    else if (r.status === 'error') {
      errors++
      log(`! ${label}: ${r.error}`)
    }
  }
  const now = await loadSpecLabels(payload)
  let products = 0
  for (const p of productPlans) {
    const r = await writeProductSpecLabels(payload, p.id, now)
    if (r.status === 'written') {
      written++
      products++
      await journal.add({ kind: 'product', ...r.entry })
    } else if (r.status === 'uk-changed') return stop(`${p.sku} (#${p.id})`, r.error)
    else if (r.status === 'error') {
      errors++
      log(`! ${p.sku} (#${p.id}): ${r.error}`)
    }
  }
  log(
    `written: ${written - products} documents, ${products} products; errors: ${errors}; journal: ${journal.file}`,
  )
  if (written) await revalidateWebAfterScript('apply:ru-content')
  return errors ? 1 : 0
}

async function main(): Promise<number> {
  const write = process.argv.includes('--write')
  const rev = process.argv.find((a) => a.startsWith('--revert='))?.slice('--revert='.length)
  if (!write && !rev) return run(false)
  // Same DB lock as «ru-auto» and apply:ru-products: product writes never race.
  const payload = await getPayload({ config })
  const r = await withRuLock(payload, () => (rev ? revert(rev) : run(true)))
  if (!r.ok) {
    log(
      'busy: the worker job «ru-auto» (or another ru command) is running — try again in a few minutes',
    )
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
