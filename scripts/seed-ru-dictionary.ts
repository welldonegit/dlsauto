import './load-env'

import { getPayload } from 'payload'

import {
  canRevertSeed,
  planDictionarySeed,
  type SeedEntry,
  type SeedJournalEntry,
} from '../src/lib/ru/dictionary-seed'
import { openJournal, readJournal } from '../src/lib/ru/journal'
import config from '../src/payload.config'
import entries from './seed/ru/dictionary.json'

/**
 * `pnpm seed:ru-dictionary [--write | --revert=<журнал>]` — starter fill of
 * «Словник перекладу (uk → ru)» (STAGE_RU_1 step 4) from
 * `scripts/seed/ru/dictionary.json`. Default is the plan. `--write` creates the
 * terms the collection does not have yet (existing rows are never changed — the
 * client's edits win) and journals every created row to
 * `${IMPORT_DIR}/ru-journal/`; a repeated run does nothing. `--revert` deletes
 * the journal's rows that are still exactly as created. The storefront does not
 * read the dictionary — no cache reset. Run it in the worker container.
 */
async function run(): Promise<void> {
  const write = process.argv.includes('--write')
  const revert = process.argv.find((a) => a.startsWith('--revert='))?.slice('--revert='.length)
  const payload = await getPayload({ config })
  const log = (m: string) => console.log(`[seed:ru-dictionary] ${m}`)

  if (revert) {
    const { command, entries: rows } = await readJournal<SeedJournalEntry>(revert)
    if (command !== 'seed-ru-dictionary')
      throw new Error(`not a seed:ru-dictionary journal: ${command}`)
    let deleted = 0
    let kept = 0
    for (const e of rows) {
      const now = await payload
        .findByID({ collection: 'ru-dictionary', id: e.id, depth: 0, disableErrors: true })
        .catch(() => null)
      if (!canRevertSeed(e, now)) {
        kept++
        log(`! kept «${e.term}» (#${e.id}): changed or gone since the write`)
        continue
      }
      await payload.delete({ collection: 'ru-dictionary', id: e.id })
      deleted++
    }
    log(`revert: deleted ${deleted}, kept ${kept}`)
    return
  }

  const existing = await payload.find({
    collection: 'ru-dictionary',
    limit: 0,
    pagination: false,
    depth: 0,
  })
  const plan = planDictionarySeed(
    entries as SeedEntry[],
    existing.docs.map((d) => d.term),
  )
  log(`file: ${(entries as SeedEntry[]).length} terms; in the collection: ${existing.docs.length}`)
  log(`to create: ${plan.create.length}; already there (not touched): ${plan.existing}`)
  for (const bad of plan.invalid) log(`! skipped (empty term or translation): ${bad}`)
  if (!write) {
    for (const e of plan.create.slice(0, 20)) log(`+ ${e.term} → ${e.replacement}`)
    if (plan.create.length > 20) log(`… and ${plan.create.length - 20} more`)
    log('plan only: nothing written. Re-run with --write to apply.')
    return
  }
  if (!plan.create.length) {
    log('nothing to do')
    return
  }
  const journal = await openJournal('seed-ru-dictionary')
  for (const e of plan.create) {
    const doc = await payload.create({
      collection: 'ru-dictionary',
      data: { term: e.term, replacement: e.replacement, published: true },
      depth: 0,
    })
    await journal.add({ id: doc.id, term: doc.term, replacement: doc.replacement ?? '' })
  }
  log(`created ${plan.create.length}; journal: ${journal.file}`)
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
