import './load-env'

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import path from 'path'

import { getPayload } from 'payload'

import { MODELS, PART_TYPES } from './seed/catalog-reference'

import config from '../src/payload.config'
import { hidesUntilReview, normalizeOem } from '../src/lib/rules'
import { resolveAvailability } from '../src/integrations/prom/availability'
import { cleanDescriptionLines, linesToRichText } from '../src/integrations/prom/description'
import { resolveModel } from '../src/integrations/prom/model'
import {
  mergeImportRows,
  parseSkuMap,
  serializeSkuMap,
  type SkuMapRow,
} from '../src/integrations/prom/sku-map'
import {
  buildCodeTypeIndex,
  charValue,
  oemCandidates,
  parseExportRow,
  parseMarkupRow,
  positionFromLabel,
  type ExportRow,
  type MarkupRow,
} from '../src/integrations/prom/parse'
import { PROM_IMPORT_CONTEXT } from '../src/integrations/prom/context'
import { productSlug } from '../src/integrations/prom/slug'
import { countCodes, resolveSku } from '../src/integrations/prom/sku'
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
const PHOTO_CONCURRENCY = 3
const DEFAULT_WARRANTY_DAYS = 14

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

// Characteristics mapped to dedicated fields or already represented elsewhere —
// kept out of the free-form specs[] («Додатково»).
const CHAR_SKIP = new Set([
  'Сумісність з маркою',
  'Сумісність з моделлю',
  'Код запчастини',
  'Стан',
  'Тип запчастини',
])

type Record_ = {
  promId: string
  sku: string
  skuReason: string
  oldKod: string
  nameUk: string
  nameRu: string
  slug: string
  partTypeName: string
  position: string | null
  modelSlug: string | null
  alsoFitsSlugs: string[]
  descUk: string[]
  descRu: string[]
  conditionText: string
  isOriginal: 'original' | 'analog' | null
  price: number
  quantity: number
  baseStatus: 'in_stock' | 'sold'
  searchUk: string
  searchRu: string
  specs: { label: string; value: string }[]
  oem: string[]
  images: string[]
  needsReview: boolean
  reasons: string[]
  location: string
}

/** Build import records from the export + markup, plus skipped rows and stats. */
function buildRecords(exportRows: string[][], markupRows: string[][]) {
  const exports = new Map<string, ExportRow>()
  for (const r of exportRows.slice(1)) {
    const row = parseExportRow(r)
    if (row.promId) exports.set(row.promId, row)
  }
  const markup = new Map<string, MarkupRow>()
  for (const r of markupRows.slice(1)) {
    const row = parseMarkupRow(r)
    if (row.promId) markup.set(row.promId, row)
  }

  // Shared-OEM index (Р47): a normalized code on ≥ 2 distinct part types.
  const kodCounts = countCodes([...exports.values()].map((e) => e.kod))
  const codeIndex = buildCodeTypeIndex(
    [...exports.values()].map((e) => ({
      oem: oemCandidates(e),
      type: markup.get(e.promId)?.type ?? '',
    })),
  )

  const records: Record_[] = []
  const skipped: { promId: string; name: string; reason: string }[] = []

  for (const [promId, ex] of exports) {
    const mk = markup.get(promId)
    const partTypeName = mk?.type ?? ''
    if (!partTypeName) {
      skipped.push({ promId, name: ex.nameUk, reason: 'тип не розпізнано (markup)' })
      continue
    }

    const reasons = new Set<string>()
    if (mk?.status === 'Перевірити') reasons.add('markup')
    if (ex.images.length === 0) reasons.add('no_photo')
    if (ex.priceFrom) reasons.add('price_from')
    if (ex.currency && ex.currency !== 'UAH') reasons.add('currency')

    const avail = resolveAvailability(ex.avail, ex.qty)
    avail.reasons.forEach((r) => reasons.add(r))

    const model = resolveModel(
      ex.group,
      ex.nameUk,
      charValue(ex, 'Сумісність з моделлю'),
      MODELS,
      partTypeName,
      ex.nameRu,
    )
    model.reasons.forEach((r) => reasons.add(r))

    // OEM: drop codes shared across ≥ 2 types so they never pull a wrong-type
    // alternative (Р47). The product itself is NOT hidden for this (owner 30.11,
    // Р47 clarification) — the dropped code stays in searchKeywords (old code).
    const oemOut: string[] = []
    for (const cand of oemCandidates(ex)) {
      const n = normalizeOem(cand)
      if (!n) continue
      if ((codeIndex.get(n)?.size ?? 0) < 2) oemOut.push(cand)
    }

    const { sku, reason: skuReason } = resolveSku(ex.kod, promId, kodCounts)

    // Old Prom code kept for search (Р59): appended to searchKeywords.
    const searchUk = [ex.searchUk, ex.kod].filter(Boolean).join(' ')
    const searchRu = [ex.searchRu, ex.kod].filter(Boolean).join(' ')

    const isOriginalRaw = charValue(ex, 'Тип запчастини').toLowerCase()
    const isOriginal = isOriginalRaw.includes('ригінал')
      ? 'original'
      : isOriginalRaw.includes('налог')
        ? 'analog'
        : null

    const specs = ex.chars
      .filter((c) => !CHAR_SKIP.has(c.name))
      .map((c) => ({ label: c.name, value: c.value }))

    records.push({
      promId,
      sku,
      skuReason,
      oldKod: ex.kod,
      nameUk: ex.nameUk || ex.nameRu || sku,
      nameRu: ex.nameRu || ex.nameUk || sku,
      slug: productSlug(ex.nameUk || sku),
      partTypeName,
      position: positionFromLabel(mk?.position ?? ''),
      modelSlug: model.modelSlug,
      alsoFitsSlugs: model.alsoFitsSlugs,
      descUk: cleanDescriptionLines(ex.descUk),
      descRu: cleanDescriptionLines(ex.descRu),
      conditionText: charValue(ex, 'Стан') || 'Без зауважень',
      isOriginal,
      price: ex.price > 0 ? ex.price : 1,
      quantity: avail.quantity,
      baseStatus: avail.status === 'sold' ? 'sold' : 'in_stock',
      searchUk,
      searchRu,
      specs,
      oem: oemOut,
      images: ex.images,
      needsReview: reasons.size > 0,
      reasons: [...reasons],
      location: ex.location,
    })
  }
  return { records, skipped }
}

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

async function writeAll(
  records: Record_[],
  skipped: { promId: string; name: string; reason: string }[],
  opts: WriteOpts,
) {
  const payload = await getPayload({ config })
  const log = (m: string) => payload.logger.info(`[import-prom] ${m}`)
  const work = opts.limit ? records.slice(0, opts.limit) : records

  // Reference ids.
  const modelId = new Map<string, number>()
  for (const m of (await payload.find({ collection: 'models', limit: 1000, depth: 0 })).docs) {
    modelId.set(m.slug as string, m.id as number)
  }
  const ptId = new Map<string, number>()
  for (const p of (await payload.find({ collection: 'part-types', limit: 1000, depth: 0 })).docs) {
    ptId.set(p.name as string, p.id as number)
  }
  const pickup = await payload.find({
    collection: 'pickup-points',
    where: { name: { like: 'Запор' } },
    limit: 1,
    depth: 0,
  })
  const zpId = pickup.docs[0]?.id as number | undefined

  // --- photo downloading with a small concurrency pool + resume ---
  const mediaByName = new Map<string, number>()
  async function ensureMedia(
    url: string,
    promId: string,
    i: number,
    alt: string,
  ): Promise<number | null> {
    const ext = (path.extname(new URL(url).pathname) || '.jpg').toLowerCase()
    const name = `prom-${promId}-${i}${MIME[ext] ? ext : '.jpg'}`
    if (mediaByName.has(name)) return mediaByName.get(name)!
    const existing = await payload.find({
      collection: 'media',
      where: { filename: { equals: name } },
      limit: 1,
      depth: 0,
    })
    if (existing.docs[0]) {
      mediaByName.set(name, existing.docs[0].id as number)
      return existing.docs[0].id as number
    }
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      const created = await payload.create({
        collection: 'media',
        data: { alt },
        file: { data: buf, mimetype: MIME[ext] ?? 'image/jpeg', name, size: buf.length },
      })
      mediaByName.set(name, created.id as number)
      return created.id as number
    } catch (e) {
      log(`WARN photo failed ${promId} #${i}: ${(e as Error).message}`)
      return null
    }
  }
  async function downloadPhotos(r: Record_): Promise<number[]> {
    const ids: (number | null)[] = new Array(r.images.length).fill(null)
    let next = 0
    async function worker() {
      while (next < r.images.length) {
        const i = next++
        ids[i] = await ensureMedia(r.images[i], r.promId, i, r.nameUk)
      }
    }
    await Promise.all(Array.from({ length: Math.min(PHOTO_CONCURRENCY, r.images.length) }, worker))
    return ids.filter((x): x is number => x != null)
  }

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
    // Hidden only when a reason other than «no_photo» needs a human (client 02.12):
    // a part with no photo is published with the placeholder, still flagged.
    const status = hidesUntilReview(r.reasons) ? 'hidden' : r.baseStatus

    const data: Record<string, unknown> = {
      sku: r.sku,
      promId: r.promId,
      name: r.nameUk,
      slug: r.slug,
      partType,
      ...(r.position ? { position: r.position } : {}),
      ...(r.modelSlug && modelId.get(r.modelSlug) ? { model: modelId.get(r.modelSlug) } : {}),
      ...(r.alsoFitsSlugs.length
        ? { alsoFits: r.alsoFitsSlugs.map((s) => modelId.get(s)).filter(Boolean) }
        : {}),
      ...(r.oem.length ? { oem: r.oem.map((number) => ({ number })) } : {}),
      ...(r.descUk.length ? { description: linesToRichText(r.descUk) } : {}),
      // Prom descriptions are chopped; the site builds the «Опис» from data. Keep
      // the imported text in the DB/search but hide it (owner 03.12).
      showDescription: false,
      conditionLabel: 'used',
      conditionText: r.conditionText,
      ...(r.isOriginal ? { isOriginal: r.isOriginal } : {}),
      ...(r.specs.length ? { specs: r.specs } : {}),
      ...(photos.length ? { photos } : {}),
      price: r.price,
      warrantyDays: DEFAULT_WARRANTY_DAYS,
      quantity: r.quantity,
      status,
      ...(zpId ? { pickupPoint: zpId } : {}),
      searchKeywords: r.searchUk,
      needsReview: r.needsReview,
      ...(r.needsReview ? { reviewReasons: r.reasons } : {}),
      // receivedAt stays empty (Р61) — imported parts are not "new". The create
      // hook would stamp «today»; PROM_IMPORT_CONTEXT tells it not to.
    }
    const doc = await payload.create({
      collection: 'products',
      data: data as never,
      context: PROM_IMPORT_CONTEXT,
    })
    // ru localized fields. Required localized fields (conditionText, specs
    // label/value) must be present on the ru write too — Payload validates the
    // written locale and does not fall back on write. specs rows must carry the
    // server-generated ids from the uk create, else Payload drops the uk rows.
    let specsRu: { id?: string | null; label: string; value: string }[] = r.specs
    if (r.specs.length) {
      const fresh = await payload.findByID({
        collection: 'products',
        id: doc.id as number,
        locale: 'uk',
      })
      const ids = (fresh.specs ?? []).map((row) => row.id)
      specsRu = r.specs.map((s, i) => ({ ...(ids[i] ? { id: ids[i] } : {}), ...s }))
    }
    await payload.update({
      collection: 'products',
      id: doc.id as number,
      locale: 'ru',
      data: {
        name: r.nameRu,
        conditionText: r.conditionText,
        searchKeywords: r.searchRu,
        ...(r.specs.length ? { specs: specsRu } : {}),
        ...(r.descRu.length ? { description: linesToRichText(r.descRu) } : {}),
      } as never,
    })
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
  const { records, skipped } = buildRecords(exportSheet.rows, markupSheet.rows)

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
    // Import writes straight to the DB, bypassing Payload revalidation hooks, so
    // the running site serves cached data until the cache is cleared (Stage 8a §6).
    // This runs outside Next and cannot revalidateTag — clear the cache after.
    console.log(
      '\n⚠ Data written directly to the DB. The running site serves stale cached data\n' +
        '  until the cache is cleared: restart the web container (prod) or clear .next (dev,\n' +
        '  `find .next -mindepth 1 -delete`). See README “Наполнение сервера”.',
    )
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
