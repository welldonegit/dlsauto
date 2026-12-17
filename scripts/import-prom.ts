import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import path from 'path'

import { getPayload } from 'payload'

import { MODELS, PART_TYPES } from './seed/catalog-reference'

import config from '../src/payload.config'
import { hidesUntilReview } from '../src/lib/rules'
import { createPromProduct, loadImportRefs, photoDownloader } from '../src/integrations/prom/create'
import {
  buildRecords,
  type ImportRecord as Record_,
  type SkippedRow,
} from '../src/integrations/prom/records'
import {
  mergeImportRows,
  parseSkuMap,
  serializeSkuMap,
  type SkuMapRow,
} from '../src/integrations/prom/sku-map'
import { readWorkbook } from '../src/integrations/prom/xlsx'

/**
 * One-off Prom catalog import (STAGE_IMPORT, CATALOG_PLAN §14, Р57–Р61).
 *
 *   pnpm import:prom            — dry run: report only, no DB writes, no photos
 *   pnpm import:prom --write    — create/update products and download photos
 *
 * Key is `promId` (= «Унікальний_ідентифікатор»). Type / position / category
 * come from the markup; the model (generation) from the Prom group + years
 * (Р60). Doubtful rows (markup «Перевірити», no photo, price «від», non-UAH,
 * undetermined model, shared OEM code) are created `hidden` with review reasons.
 * Re-running never duplicates and never clobbers manual edits (idempotent by
 * promId; existing products are only topped up with missing photos).
 */

const EXPORT_DEFAULT = 'docs/products/private/export-products-20-11-26_15-30-47.xlsx'
const MARKUP_DEFAULT = 'docs/products/DLSAuto_prom_rozmitka.xlsx'
// Output path for the promId→sku map. Defaults to the repo's private folder
// (local dev); override with PROM_SKU_MAP_OUT when running from the worker image
// on the server, where the repo path is not writable (deploy prep §1).
const SKU_MAP_OUT = process.env.PROM_SKU_MAP_OUT || 'docs/products/private/prom-sku-map.csv'
/**
 * Write the promId → prom_code → temp_sku → new_sku map (private, for re-numbering).
 * Unified schema shared with renumber:sku; PRESERVES any new_sku already written by
 * renumber:sku so a re-import never erases the renumbering map (owner 02.12).
 */
function writeSkuMap(records: Record_[]): void {
  const prev = existsSync(SKU_MAP_OUT)
    ? parseSkuMap(readFileSync(SKU_MAP_OUT, 'utf8'))
    : new Map<string, SkuMapRow>()
  const rows = mergeImportRows(
    prev,
    records.map((r) => ({ promId: r.promId, prom_code: r.oldKod, temp_sku: r.sku })),
  )
  mkdirSync(path.dirname(SKU_MAP_OUT), { recursive: true })
  writeFileSync(SKU_MAP_OUT, serializeSkuMap(rows), 'utf8')
}

function printReport(records: Record_[], skipped: { reason: string }[], label: string): void {
  const total = records.length
  const review = records.filter((r) => r.needsReview)
  const hidden = records.filter((r) => hidesUntilReview(r.reasons))
  const sold = records.filter((r) => !hidesUntilReview(r.reasons) && r.baseStatus === 'sold')
  const published = records.filter(
    (r) => !hidesUntilReview(r.reasons) && r.baseStatus === 'in_stock',
  )

  const byReason = new Map<string, number>()
  for (const r of review)
    for (const reason of r.reasons) byReason.set(reason, (byReason.get(reason) ?? 0) + 1)

  const byCategory = new Map<string, number>()
  for (const r of records) {
    const cat = PART_TYPES.find((p) => p.name === r.partTypeName)?.categorySlug ?? '—'
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + 1)
  }

  const out: string[] = []
  out.push(`\n==================== ${label} ====================`)
  out.push(`всього записів:      ${total}  (+ пропущено ${skipped.length})`)
  out.push(`публікується:        ${published.length}`)
  out.push(`приховано (review):  ${hidden.length}`)
  out.push(`на перевірці (всього, вкл. опубліковані без фото): ${review.length}`)
  out.push(`продано:             ${sold.length}`)
  out.push(`SKU згенеровано:     ${records.filter((r) => r.skuReason !== 'kod_unique').length}`)
  out.push('\nпричини перевірки:')
  for (const [reason, n] of [...byReason.entries()].sort((a, b) => b[1] - a[1])) {
    const ex = review
      .filter((r) => r.reasons.includes(reason))
      .slice(0, 3)
      .map((r) => r.promId)
    out.push(`  ${reason.padEnd(14)} ${String(n).padStart(4)}   напр.: ${ex.join(', ')}`)
  }
  out.push('\nрозподіл за 9 категоріями:')
  for (const [cat, n] of [...byCategory.entries()].sort((a, b) => b[1] - a[1])) {
    out.push(`  ${cat.padEnd(22)} ${String(n).padStart(4)}`)
  }
  if (skipped.length) {
    out.push('\nпропущені (не імпортуються):')
    const byR = new Map<string, number>()
    for (const s of skipped) byR.set(s.reason, (byR.get(s.reason) ?? 0) + 1)
    for (const [r, n] of byR) out.push(`  ${r}: ${n}`)
  }
  out.push('================================================\n')
  console.log(out.join('\n'))
}

// ----------------------------------------------------------------- write mode
type WriteOpts = {
  skipPhotos: boolean
  limit: number | null
  pruneDemo: boolean
  reset: boolean
}

async function writeAll(records: Record_[], skipped: SkippedRow[], opts: WriteOpts) {
  const payload = await getPayload({ config })
  const log = (m: string) => payload.logger.info(`[import-prom] ${m}`)
  const work = opts.limit ? records.slice(0, opts.limit) : records

  // Reference ids.
  const refs = await loadImportRefs(payload)
  const { ptId } = refs
  const downloadPhotos = photoDownloader(payload, log)

  // Remove the seed demo products (DLS-3C-…) before importing so the live
  // catalog has no duplicates — several demo rows carry real promIds, so
  // deleting them first lets the import recreate those parts with proper SKUs.
  // Tests keep using fixtures, not these DB rows. Skipped on a --limit run.
  if (opts.pruneDemo && !opts.limit) {
    const demo = await payload.find({
      collection: 'products',
      where: { sku: { like: 'DLS-3C-' } },
      limit: 1000,
      depth: 0,
    })
    for (const d of demo.docs) await payload.delete({ collection: 'products', id: d.id as number })
    log(`pruned ${demo.docs.length} demo products (DLS-3C-…)`)
  }

  // --reset: delete import-managed products (those with a promId) so the import
  // re-creates them from scratch — used when the import logic/rules changed.
  // Scoped to promId-bearing rows (never non-import products); id-by-id, not a
  // blanket delete. Skipped on a --limit run.
  if (opts.reset && !opts.limit) {
    let removed = 0
    for (;;) {
      const batch = await payload.find({
        collection: 'products',
        where: { promId: { exists: true } },
        limit: 200,
        depth: 0,
      })
      if (!batch.docs.length) break
      for (const d of batch.docs)
        await payload.delete({ collection: 'products', id: d.id as number })
      removed += batch.docs.length
    }
    log(`reset: removed ${removed} import-managed products (promId set)`)
  }

  let created = 0
  let updated = 0
  let unchanged = 0
  let photoSkipped = 0
  for (const r of work) {
    const partType = ptId.get(r.partTypeName)
    if (!partType) {
      skipped.push({
        promId: r.promId,
        name: r.nameUk,
        reason: `partType "${r.partTypeName}" missing in DB`,
      })
      continue
    }
    const existing = await payload.find({
      collection: 'products',
      where: { promId: { equals: r.promId } },
      limit: 1,
      depth: 0,
    })

    // Idempotent: never clobber manual edits. Existing product → only top up
    // missing photos (resume after an interrupted download), otherwise skip.
    if (existing.docs[0]) {
      const doc = existing.docs[0]
      const have = Array.isArray(doc.photos) ? doc.photos.length : 0
      if (opts.skipPhotos || have >= r.images.length) {
        unchanged += 1
        continue
      }
      const photos = await downloadPhotos(r)
      if (photos.length > have) {
        await payload.update({
          collection: 'products',
          id: doc.id as number,
          data: { photos } as never,
        })
        updated += 1
      } else {
        unchanged += 1
      }
      continue
    }

    const photos = opts.skipPhotos ? [] : await downloadPhotos(r)
    if (!opts.skipPhotos && photos.length < r.images.length) {
      photoSkipped += r.images.length - photos.length
    }
    await createPromProduct(payload, r, partType, refs, photos, { sku: 'record' })
    created += 1
    if (created % 100 === 0) log(`created ${created}…`)
  }
  log(
    `done — created ${created}, updated(photos) ${updated}, unchanged ${unchanged}, photos failed ${photoSkipped}, skipped ${skipped.length}`,
  )
}

async function main() {
  const write = process.argv.includes('--write')
  const exportPath =
    process.argv.find((a) => a.endsWith('.xlsx') && a.includes('export')) ?? EXPORT_DEFAULT
  const markupPath =
    process.argv.find((a) => a.endsWith('.xlsx') && a.includes('rozmitka')) ?? MARKUP_DEFAULT

  const exportSheet = readWorkbook(readFileSync(path.resolve(exportPath)))[0]
  const markupSheet = readWorkbook(readFileSync(path.resolve(markupPath)))[0]
  const { records, skipped } = buildRecords(exportSheet.rows, markupSheet.rows, MODELS)

  writeSkuMap(records)
  printReport(records, skipped, write ? 'ЗАПИС (WRITE)' : 'ПРОБНИЙ ПРОГІН (DRY RUN)')
  console.log(`sku-map → ${SKU_MAP_OUT}`)

  if (write) {
    const limitArg = process.argv.find((a) => a.startsWith('--limit='))
    const skipPhotos = process.argv.includes('--skip-photos')
    const opts: WriteOpts = {
      skipPhotos,
      limit: limitArg ? Number(limitArg.split('=')[1]) : null,
      // Prune seed demo on a full run (not on a --limit partial one).
      pruneDemo: !process.argv.includes('--no-prune-demo'),
      reset: process.argv.includes('--reset'),
    }
    await writeAll(records, skipped, opts)
    // Written outside Next (no revalidateTag here) — ask the running web to drop
    // its cache. Warns, never fails.
    await revalidateWebAfterScript('import:prom')
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
