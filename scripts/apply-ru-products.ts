import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { getPayload } from 'payload'

import {
  loadDictionary,
  loadProducts,
  loadSpecLabels,
  revertProductRu,
  writeProductMarks,
  writeProductRu,
  type JournalEntry,
} from '../src/lib/ru/apply'
import { journalDir, openJournal, readJournal } from '../src/lib/ru/journal'
import { withRuLock } from '../src/lib/ru/lock'
import {
  latinDigitTokens,
  planProductRu,
  specLabelsOf,
  type ProductRuPlan,
} from '../src/lib/ru/products'
import config from '../src/payload.config'

/**
 * `pnpm apply:ru-products [--write | --revert=<журнал>]` (STAGE_RU_1 step 5,
 * owner 20.12) — ru of every product = translation of its uk by «Словник
 * перекладу»: the name; conditionText + specs. Groups marked «вручну» are kept;
 * a ru that came from Prom is translated anew (its old value is journaled).
 *
 * Default — the plan: products and fields to change, words «не перекладено»
 * with product counts (file `ru-missing-*.csv`), and `ru-latin-diff-*.csv` for
 * the client — names whose Latin / digits in uk differ from the current ru.
 * `--write` — one Payload transaction per product (uk read → ru write → uk
 * re-read; uk moved → rollback and STOP); journal «було → стало» in
 * `${IMPORT_DIR}/ru-journal/`; web cache reset at the end. A repeated run does
 * nothing. `--revert=<file>` — back to «було» where the value is still
 * «стало», in transactions too. Run it in the worker container.
 */
const TAG = '[apply:ru-products]'
const log = (m: string) => console.log(`${TAG} ${m}`)

function csv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  return rows.map((r) => r.map(cell).join(',')).join('\n') + '\n'
}

function tsName(): string {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
}

async function run(): Promise<number> {
  const write = process.argv.includes('--write')
  const revert = process.argv.find((a) => a.startsWith('--revert='))?.slice('--revert='.length)
  const payload = await getPayload({ config })

  if (revert) {
    const { command, entries } = await readJournal<JournalEntry>(revert)
    if (command !== 'apply-ru-products')
      throw new Error(`not an apply:ru-products journal: ${command}`)
    const journal = await openJournal('apply-ru-products-revert')
    let back = 0
    let same = 0
    for (const e of entries) {
      const r = await revertProductRu(payload, e)
      if (r.status === 'written') {
        back++
        await journal.add(r.entry)
      } else if (r.status === 'same' || r.status === 'gone') same++
      else {
        log(`! ${e.sku} (#${e.id}): ${r.error}`)
        if (r.status === 'uk-changed') return 1
      }
    }
    log(`revert: ${back} products back, ${same} unchanged since; journal: ${journal.file}`)
    if (back) await revalidateWebAfterScript('apply:ru-products')
    return 0
  }

  const { dict, rows } = await loadDictionary(payload)
  const specLabels = await loadSpecLabels(payload)
  const [uk, ru] = await Promise.all([loadProducts(payload, 'uk'), loadProducts(payload, 'ru')])
  const ruById = new Map(ru.map((d) => [d.id, d]))
  const plans: ProductRuPlan[] = []
  const marksOnly: ProductRuPlan[] = []
  const missing = new Map<string, number>()
  const latinDiff: (string | null | undefined)[][] = [['sku', 'uk', 'ru']]
  let manualName = 0
  let manualAttrs = 0
  for (const u of uk) {
    const r = ruById.get(u.id) ?? { id: u.id }
    const p = planProductRu(u, r, dict, specLabelsOf(specLabels, u))
    for (const w of p.missing) missing.set(w, (missing.get(w) ?? 0) + 1)
    if (p.manual.name) manualName++
    if (p.manual.attrs) manualAttrs++
    if (p.write) plans.push(p)
    else if (p.marksOnly) marksOnly.push(p)
    if (r.name && latinDigitTokens(u.name) !== latinDigitTokens(r.name)) {
      latinDiff.push([u.sku, u.name, r.name])
    }
  }
  const fields = { name: 0, conditionText: 0, specs: 0 }
  for (const p of plans) {
    for (const c of p.changes) {
      if (c.field === 'name') fields.name++
      else if (c.field === 'conditionText') fields.conditionText++
      else fields.specs++
    }
  }
  const published = rows.filter((r) => r.published && r.replacement).length
  log(`dictionary: ${rows.length} terms, ${published} published with a translation`)
  log(
    `products: ${uk.length}; ru writes: ${plans.length}; marks only (no ru write, no hooks): ${marksOnly.length}`,
  )
  log(
    `fields to change: name ${fields.name}, conditionText ${fields.conditionText}, specs label/value ${fields.specs}`,
  )
  log(`kept «вручну»: name ${manualName}, condition+specs ${manualAttrs}`)
  const missingSorted = [...missing.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'uk'),
  )
  log(`words «не перекладено»: ${missingSorted.length}`)
  for (const [w, n] of missingSorted.slice(0, 50)) log(`  ${w} — ${n}`)
  if (missingSorted.length > 50) log(`  … and ${missingSorted.length - 50} more (file)`)
  const stamp = tsName()
  const dir = journalDir()
  await mkdir(dir, { recursive: true, mode: 0o750 })
  const missingFile = path.join(dir, `ru-missing-${stamp}.csv`)
  const latinFile = path.join(dir, `ru-latin-diff-${stamp}.csv`)
  await writeFile(missingFile, csv([['word', 'products'], ...missingSorted]), 'utf8')
  await writeFile(latinFile, csv(latinDiff), 'utf8')
  log(`uk/ru Latin+digits differ in ${latinDiff.length - 1} names: ${latinFile}`)
  log(`untranslated words: ${missingFile}`)
  for (const p of plans.slice(0, 5)) {
    for (const c of p.changes.slice(0, 2))
      log(`  ${p.sku} ${c.field}: «${c.from ?? '—'}» → «${c.to}»`)
  }

  if (!write) {
    log('plan only: nothing written. Re-run with --write to apply.')
    return 0
  }
  // Marks first: plain column updates, no hooks, no cache reset (STAGE_RU_4).
  let marked = 0
  for (const p of marksOnly) {
    if (await writeProductMarks(payload, p.id, p.ruAuto.from, p.ruAuto.to)) marked++
  }
  if (marksOnly.length) log(`marks only: ${marked} of ${marksOnly.length}`)
  if (!plans.length) {
    log('no ru writes')
    return 0
  }
  const journal = await openJournal('apply-ru-products')
  let written = 0
  let errors = 0
  for (const [i, p] of plans.entries()) {
    const r = await writeProductRu(payload, p.id, dict, undefined, specLabels)
    if (r.status === 'written') {
      written++
      await journal.add(r.entry)
    } else if (r.status === 'uk-changed') {
      log(`STOP ${p.sku} (#${p.id}): ${r.error}`)
      log(`written before the stop: ${written}; journal: ${journal.file}`)
      if (written) await revalidateWebAfterScript('apply:ru-products')
      return 1
    } else if (r.status === 'error') {
      errors++
      log(`! ${p.sku} (#${p.id}): ${r.error}`)
    }
    if ((i + 1) % 100 === 0) log(`… ${i + 1}/${plans.length}`)
  }
  log(`written: ${written}, errors: ${errors}; journal: ${journal.file}`)
  if (written) await revalidateWebAfterScript('apply:ru-products')
  return errors ? 1 : 0
}

async function main(): Promise<number> {
  const writes = process.argv.some((a) => a === '--write' || a.startsWith('--revert='))
  if (!writes) return run()
  // Same DB lock as the worker job «ru-auto»: never two ru writers at once.
  const payload = await getPayload({ config })
  const r = await withRuLock(payload, run)
  if (!r.ok) {
    log(
      'busy: the worker job «ru-auto» (or another apply:ru-products) is running — try again in a few minutes',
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
