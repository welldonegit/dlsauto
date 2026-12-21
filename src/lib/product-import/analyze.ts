import type { Payload } from 'payload'

import type { PositionRule } from '@/lib/rules/position'

import type { ArchiveCatalog, ArchiveFile } from './archive'
import { commonColumn } from './columns'
import { findRowFolder, indexFolders, type FolderIndex } from './folders'
import { nameKey } from './names'
import {
  CONDITION_VALUE,
  ORIGINAL_VALUE,
  parseRow,
  rowKeys,
  similarKey,
  tableLabelOf,
  updateSku,
  type CategoryRef,
  type CurrentProduct,
  type ImportDicts,
  type ModelRef,
  type Msg,
  type ParsedRow,
  type SpecValue,
} from './parse'
import { buildTypeDictionary } from './part-type'
import { pool } from './service'
import { templateModelLabel } from './template'

/**
 * Check of an import batch before anything is created (batch 26, session
 * 26.2a, ARCH §4.2–4.4, §8, §10): every row is parsed against the live
 * dictionaries, matched to its photo folder, compared with the product it
 * updates and with products imported in the last 30 days, and stored on the
 * row (`kind`, `data`, `errors`, `warnings`, `photoFiles`, `similarTo`, `diff`,
 * `rowKey`). Run by the worker when the table is checked and no file is being
 * checked; again whenever the set of files changes or «Перевірити ще раз» is
 * pressed. Nothing is created here (26.2b).
 */

const SIMILAR_DAYS = 30
/** Photo files per row kept for the queue (more is refused — a folder is one part). */
const MAX_PHOTOS_PER_ROW = 60

export type PhotoFile = {
  upload: number
  path: string
  role: 'main' | 'extra' | 'defect'
  order: number
  kind: ArchiveFile['kind']
}

export type SimilarRef = { batchId: number; batchDate: string; productId: number; sku: string }

export type ArchiveNote = { uploadId: number | null; fileName: string | null; text: string }

export type AnalysisCounts = {
  rows: number
  /** Empty new rows, skipped (owner 13.12). */
  skipped: number
  new: number
  newErrors: number
  update: number
  updateErrors: number
  unchanged: number
  review: number
  /** New rows without errors whose type is not known yet — need a pick (В16). */
  needType: number
  similar: number
  warnings: number
}

// --------------------------------------------------------------- dictionaries

type Rel = number | { id: number } | null | undefined
const relId = (r: Rel): number | null => (r == null ? null : typeof r === 'object' ? r.id : r)

export async function loadImportDicts(payload: Payload): Promise<ImportDicts> {
  const [types, cats, models, points] = await Promise.all([
    payload.find({
      collection: 'part-types',
      depth: 0,
      limit: 1000,
      pagination: false,
      // Type is matched by its uk name + «Синоніми назви» (STAGE_RU_3).
      locale: 'uk',
      overrideAccess: true,
    }),
    payload.find({
      collection: 'categories',
      depth: 0,
      limit: 100,
      pagination: false,
      locale: 'uk',
      overrideAccess: true,
    }),
    payload.find({
      collection: 'models',
      depth: 1,
      limit: 1000,
      pagination: false,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'pickup-points',
      depth: 0,
      limit: 100,
      pagination: false,
      locale: 'uk',
      overrideAccess: true,
    }),
  ])
  const typeCategory = new Map<number, number>()
  for (const t of types.docs) {
    const c = relId(t.category as Rel)
    if (c != null) typeCategory.set(t.id, c)
  }
  const categories = new Map<number, CategoryRef>()
  for (const c of cats.docs) {
    categories.set(c.id, {
      id: c.id,
      name: c.name,
      slug: c.slug ?? '',
      specs: (c.specTemplate ?? []).map((s) => ({
        key: s.key,
        name: s.name,
        unit: s.unit ?? null,
        type: s.type,
        required: Boolean(s.required),
        requiredForTypes: (s.requiredForTypes ?? [])
          .map((t) => relId(t as Rel))
          .filter((x): x is number => x != null),
        options: (s.options ?? []).map((o) => o.value).filter(Boolean),
      })),
    })
  }
  const modelRefs: ModelRef[] = models.docs.map((m) => {
    const brand = typeof m.brand === 'object' && m.brand ? m.brand.name : ''
    return {
      id: m.id,
      brand,
      name: m.name,
      slug: m.slug ?? String(m.id),
      gen: m.generation ?? undefined,
      generation: m.generation ?? null,
      from: m.yearFrom ?? undefined,
      to: m.yearTo ?? undefined,
      label: templateModelLabel({
        brand,
        name: m.name,
        generation: m.generation,
        yearFrom: m.yearFrom,
        yearTo: m.yearTo,
      }),
    }
  })
  return {
    types: buildTypeDictionary(
      types.docs.map((t) => ({
        id: t.id,
        name: t.name ?? '',
        positionRule: t.positionRule as PositionRule,
        aliases: (t.aliases ?? []).map((a) => a.value).filter(Boolean),
      })),
    ),
    typeCategory,
    categories,
    models: modelRefs,
    pickupPoints: points.docs.map((p) => ({
      id: p.id,
      name: p.name,
      isDefault: Boolean(p.isDefault),
    })),
  }
}

// --------------------------------------------------------- products to update

type CurrentWithCategory = CurrentProduct & { categoryId: number | null }

async function loadCurrent(
  payload: Payload,
  skus: string[],
): Promise<Map<string, CurrentWithCategory>> {
  const out = new Map<string, CurrentWithCategory>()
  if (!skus.length) return out
  const found = await payload.find({
    collection: 'products',
    where: { sku: { in: skus } },
    depth: 0,
    limit: skus.length,
    pagination: false,
    locale: 'uk',
    overrideAccess: true,
  })
  const donorIds = [
    ...new Set(found.docs.map((p) => relId(p.donor as Rel)).filter((x): x is number => x != null)),
  ]
  const donors = donorIds.length
    ? await payload.find({
        collection: 'donors',
        where: { id: { in: donorIds } },
        depth: 0,
        limit: donorIds.length,
        pagination: false,
        overrideAccess: true,
      })
    : { docs: [] }
  const donorById = new Map(donors.docs.map((d) => [d.id, d]))
  for (const p of found.docs) {
    const donor = donorById.get(relId(p.donor as Rel) ?? -1)
    out.set(p.sku, {
      id: p.id,
      sku: p.sku,
      updatedAt: p.updatedAt,
      name: p.name ?? '',
      modelId: relId(p.model as Rel),
      price: p.price ?? null,
      conditionLabel: tableLabelOf(CONDITION_VALUE, p.conditionLabel),
      conditionText: p.conditionText ?? '',
      warrantyDays: p.warrantyDays ?? null,
      oem: (p.oem ?? []).map((o) => o.number),
      cross: (p.crossNumbers ?? []).map((o) => o.number),
      alsoFits: (p.alsoFits ?? [])
        .map((m) => relId(m as Rel))
        .filter((x): x is number => x != null),
      pickupPointId: relId(p.pickupPoint as Rel),
      isOriginal: tableLabelOf(ORIGINAL_VALUE, p.isOriginal),
      donorLabel: donor?.label ?? null,
      donorYear: donor?.year ?? null,
      specValues: (p.specValues ?? []).map((s): SpecValue => ({
        key: s.key ?? '',
        label: s.label,
        value: s.value,
      })),
      categoryId: relId(p.category as Rel),
    })
  }
  return out
}

/** Former articles → the current one (`previousSkus`, ARCH §4.3 В2). */
async function loadRenamed(payload: Payload, skus: string[]): Promise<Map<string, string>> {
  if (!skus.length) return new Map()
  const r = await pool(payload).query<{ old: string; sku: string }>(
    `SELECT t.text AS old, p.sku FROM products_texts t JOIN products p ON p.id = t.parent_id
     WHERE t.path = 'previousSkus' AND t.text = ANY($1::text[])`,
    [skus],
  )
  return new Map(r.rows.map((x) => [x.old, x.sku]))
}

/** Products made by other import batches in the last 30 days (ARCH §4.4). */
async function loadRecentImported(
  payload: Payload,
  batchId: number,
): Promise<Map<string, SimilarRef[]>> {
  const r = await pool(payload).query<{
    id: number
    sku: string
    name: string | null
    model_id: number | null
    price: string | null
    batch_id: number
    batch_created: Date
  }>(
    `SELECT p.id, p.sku, l.name, p.model_id, p.price, p.import_batch_id AS batch_id,
            b.created_at AS batch_created
     FROM products p
     JOIN import_batches b ON b.id = p.import_batch_id
     LEFT JOIN products_locales l ON l._parent_id = p.id AND l._locale = 'uk'
     WHERE p.import_batch_id IS NOT NULL AND p.import_batch_id <> $1
       AND p.created_at > now() - ($2 || ' days')::interval`,
    [batchId, String(SIMILAR_DAYS)],
  )
  const out = new Map<string, SimilarRef[]>()
  for (const p of r.rows) {
    const key = similarKey(p.name ?? '', p.model_id, p.price == null ? null : Number(p.price))
    const list = out.get(key) ?? []
    list.push({
      batchId: p.batch_id,
      batchDate: p.batch_created.toISOString(),
      productId: p.id,
      sku: p.sku,
    })
    out.set(key, list)
  }
  return out
}

// ------------------------------------------------------------------- folders

type ArchiveIndex = {
  uploadId: number
  fileName: string
  index: FolderIndex
  catalog: ArchiveCatalog
}

const kyivDate = (iso: string) =>
  new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', dateStyle: 'short' }).format(
    new Date(iso),
  )

const short = (path: string) => path.split('/').pop() ?? path

function photoCheck(
  folder: string,
  archives: ArchiveIndex[],
  errors: Msg[],
  warnings: Msg[],
): PhotoFile[] {
  if (!archives.length) {
    errors.push({
      code: 'folder_not_found',
      text: `Папку «${folder}» не знайдено: архів з фото не завантажено.`,
    })
    return []
  }
  const hits = archives
    .map((a) => ({ a, f: findRowFolder(a.index, folder) }))
    .filter(
      (x): x is { a: ArchiveIndex; f: NonNullable<ReturnType<typeof findRowFolder>> } => !!x.f,
    )
  if (hits.length === 0) {
    errors.push({ code: 'folder_not_found', text: `Папку «${folder}» не знайдено в архівах.` })
    return []
  }
  if (hits.length > 1) {
    errors.push({
      code: 'folder_twice',
      text: `Папка «${folder}» є в кількох архівах (${hits.map((h) => h.a.fileName).join(', ')}) — залиште в одному.`,
    })
    return []
  }
  const { a, f } = hits[0]
  const all = [...f.photos, ...f.defects]
  const notImage = all.filter((p) => p.kind === 'other' || p.kind === 'archive')
  if (notImage.length)
    errors.push({
      code: 'not_image',
      text: `У папці «${f.name}» не фото: ${notImage
        .slice(0, 3)
        .map((p) => short(p.path))
        .join(', ')}${notImage.length > 3 ? ` і ще ${notImage.length - 3}` : ''}.`,
    })
  if (f.photos.length === 0) {
    errors.push({
      code: 'folder_empty',
      text: `У папці «${f.name}» немає фото (головне — перше в папці).`,
    })
    return []
  }
  if (all.length > MAX_PHOTOS_PER_ROW)
    errors.push({
      code: 'too_many_photos',
      text: `У папці «${f.name}» ${all.length} файлів — не більше ${MAX_PHOTOS_PER_ROW}.`,
    })
  if (f.photos[0].kind === 'heic')
    warnings.push({
      code: 'heic_main',
      text: `Головне фото «${short(f.photos[0].path)}» у форматі HEIC — експортуйте в JPEG. Без головного фото товар не можна буде опублікувати.`,
    })
  const heicExtra = all.slice(1).filter((p) => p.kind === 'heic').length
  if (heicExtra)
    warnings.push({
      code: 'heic_extra',
      text: `${heicExtra} фото у форматі HEIC буде пропущено — експортуйте в JPEG.`,
    })
  if (f.nested.length)
    warnings.push({
      code: 'nested_ignored',
      text: `У папці «${f.name}» вкладені папки (крім «дефекти») пропущено: ${f.nested.length} файлів.`,
    })
  const files: PhotoFile[] = []
  f.photos.forEach((p, i) =>
    files.push({
      upload: a.uploadId,
      path: p.path,
      role: i === 0 ? 'main' : 'extra',
      order: i,
      kind: p.kind,
    }),
  )
  f.defects.forEach((p, i) =>
    files.push({ upload: a.uploadId, path: p.path, role: 'defect', order: i, kind: p.kind }),
  )
  return files
}

// ------------------------------------------------------------------ analysis

type DbRow = {
  id: number
  sheet: string
  row_number: string
  raw: Record<string, string>
  manual_type: string | null
}

type UploadState = {
  id: number
  kind: 'table' | 'archive'
  state: string
  file_name: string
  catalog: unknown
}

/** What the analysis depends on, besides the dictionaries: the files and a recheck stamp. */
export function analysisSignature(uploads: UploadState[], recheck: number): string {
  const done = uploads
    .filter((u) => u.state === 'complete')
    .map((u) => `${u.kind[0]}${u.id}`)
    .join(',')
  const open = uploads.filter((u) => u.state === 'uploading').length
  return `${done}|${open}|${recheck}`
}

type Totals = {
  analysis?: { sig: string; at: string; counts: AnalysisCounts; recheck?: number } | null
  recheck?: number
}

/**
 * Analyse the active batch if its files are settled and the stored analysis is
 * not for this set of files. Returns true when it ran.
 */
export async function analyzeActiveBatch(
  payload: Payload,
  log: (level: 'info' | 'warn' | 'error', msg: string) => void,
): Promise<boolean> {
  const db = pool(payload)
  const b = await db.query<{ id: number; totals: Totals | null; template: string | null }>(
    `SELECT id, totals, template FROM import_batches WHERE active AND status = 'uploading' LIMIT 1`,
  )
  const batch = b.rows[0]
  if (!batch) return false
  const ups = await db.query<UploadState>(
    `SELECT id, kind, state, file_name, catalog FROM import_uploads
     WHERE batch_id = $1 AND state <> 'rejected' ORDER BY id`,
    [batch.id],
  )
  const table = ups.rows.find((u) => u.kind === 'table' && u.state === 'complete')
  if (!table) return false
  if (ups.rows.some((u) => u.state === 'received' || u.state === 'checking')) return false
  const recheck = batch.totals?.recheck ?? 0
  const sig = analysisSignature(ups.rows, recheck)
  if (batch.totals?.analysis?.sig === sig) return false

  const started = Date.now()
  const result = await analyzeBatch(payload, batch.id, ups.rows, table)
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const lock = await client.query<{ active: boolean; status: string; totals: Totals | null }>(
      'SELECT active, status, totals FROM import_batches WHERE id = $1 FOR UPDATE',
      [batch.id],
    )
    const now = lock.rows[0]
    // Cancelled, or a file / recheck changed while analysing — the next tick redoes it.
    if (!now?.active || now.status !== 'uploading' || (now.totals?.recheck ?? 0) !== recheck) {
      await client.query('ROLLBACK')
      return false
    }
    for (const r of result.rows) {
      await client.query(
        `UPDATE import_rows SET row_key = $2, kind = $3, data = $4::jsonb, errors = $5::jsonb,
           warnings = $6::jsonb, folder = $7, photo_files = $8::jsonb, similar_to = $9::jsonb,
           confirmed = false, diff = $10::jsonb, diff_base_updated_at = $11, product_id = $12,
           updated_at = now()
         WHERE id = $1`,
        [
          r.id,
          r.rowKey,
          r.kind,
          JSON.stringify(r.data),
          JSON.stringify(r.errors),
          JSON.stringify(r.warnings),
          r.folder || null,
          JSON.stringify(r.photoFiles),
          r.similarTo.length ? JSON.stringify(r.similarTo) : null,
          r.diff ? JSON.stringify(r.diff) : null,
          r.baseUpdatedAt,
          r.productId,
        ],
      )
    }
    const totals: Totals = {
      ...(now.totals ?? {}),
      analysis: { sig, at: new Date().toISOString(), counts: result.counts },
    }
    await client.query(
      `UPDATE import_batches SET totals = $2::jsonb, archive_notes = $3::jsonb, updated_at = now()
       WHERE id = $1`,
      [batch.id, JSON.stringify(totals), JSON.stringify(result.notes)],
    )
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw e
  } finally {
    client.release()
  }
  log(
    'info',
    `batch ${batch.id}: ${result.rows.length} rows analysed in ${Date.now() - started} ms`,
  )
  return true
}

/** «Перевірити ще раз»: the next worker tick redoes the analysis (dictionaries changed). */
export async function requestRecheck(payload: Payload, batchId: number): Promise<void> {
  await pool(payload).query(
    `UPDATE import_batches
     SET totals = jsonb_set(coalesce(totals, '{}'::jsonb), '{recheck}',
           to_jsonb(coalesce((totals->>'recheck')::int, 0) + 1)),
         last_activity_at = now()
     WHERE id = $1 AND active AND status = 'uploading'`,
    [batchId],
  )
}

export type AnalysedRow = {
  id: number
  rowKey: string
  kind: 'new' | 'update' | 'skip'
  data: unknown
  errors: Msg[]
  warnings: Msg[]
  folder: string
  photoFiles: PhotoFile[]
  similarTo: SimilarRef[]
  diff: unknown[] | null
  baseUpdatedAt: string | null
  productId: number | null
}

export async function analyzeBatch(
  payload: Payload,
  batchId: number,
  uploads: UploadState[],
  table: UploadState,
): Promise<{ rows: AnalysedRow[]; counts: AnalysisCounts; notes: ArchiveNote[] }> {
  const db = pool(payload)
  const rowsR = await db.query<DbRow>(
    `SELECT id, sheet, row_number, raw, data->>'manualTypeId' AS manual_type
     FROM import_rows WHERE batch_id = $1 ORDER BY id`,
    [batchId],
  )
  const dbRows = rowsR.rows
  const dicts = await loadImportDicts(payload)

  // Which columns the table has, per sheet (from the table check, 26.1).
  const sheets = new Map<string, string[]>()
  for (const s of (table.catalog as { sheets?: { name: string; headers?: string[] }[] } | null)
    ?.sheets ?? [])
    sheets.set(s.name, s.headers ?? [])
  const has = (sheet: string, col: string) =>
    (sheets.get(sheet) ?? []).some((h) => commonColumn(h) === col)

  // Update rows: products by current article, former articles.
  const skus = [
    ...new Set(dbRows.map((r) => updateSku(skuOf(r.raw))).filter((s): s is string => !!s)),
  ]
  const current = await loadCurrent(payload, skus)
  const renamed = await loadRenamed(
    payload,
    skus.filter((s) => !current.has(s)),
  )

  const parsed: ParsedRow[] = dbRows.map((r) => {
    const sku = updateSku(skuOf(r.raw))
    const cur = sku ? (current.get(sku) ?? null) : null
    return parseRow(r.raw, {
      dicts,
      sheet: r.sheet,
      hasCrossColumn: has(r.sheet, 'cross'),
      current: cur,
      renamedTo: sku ? (renamed.get(sku) ?? null) : null,
      productCategoryId: cur?.categoryId ?? null,
      manualTypeId: r.manual_type ? Number(r.manual_type) : null,
    })
  })

  // One article in two rows — an error of both (Р43, owner 12.12).
  const skuRows = new Map<string, number[]>()
  parsed.forEach((p, i) => {
    if (p.kind !== 'update') return
    skuRows.set(p.sku, [...(skuRows.get(p.sku) ?? []), i])
  })
  for (const [sku, idx] of skuRows) {
    if (idx.length < 2) continue
    const where = idx.map((i) => `${dbRows[i].sheet}:${dbRows[i].row_number}`).join(', ')
    for (const i of idx) {
      const p = parsed[i]
      p.errors.push({ code: 'sku_twice', text: `Артикул ${sku} у кількох рядках (${where}).` })
      if (p.kind === 'update') p.diff = []
    }
  }

  // Photo folders (new rows of a table with «Папка з фото»).
  const archives: ArchiveIndex[] = []
  const wanted = parsed.flatMap((p) => (p.kind === 'new' && p.folder ? [p.folder] : []))
  for (const u of uploads) {
    if (u.kind !== 'archive' || u.state !== 'complete' || !u.catalog) continue
    const catalog = u.catalog as ArchiveCatalog
    archives.push({
      uploadId: u.id,
      fileName: u.file_name,
      catalog,
      index: indexFolders(catalog.files, wanted.length ? wanted : null),
    })
  }
  const folderRows = new Map<string, number[]>()
  parsed.forEach((p, i) => {
    if (p.kind !== 'new' || !p.folder) return
    const k = nameKey(p.folder)
    folderRows.set(k, [...(folderRows.get(k) ?? []), i])
  })

  const recent = await loadRecentImported(payload, batchId)
  const keys = rowKeys(dbRows.map((r) => r.raw))
  const counts: AnalysisCounts = {
    rows: dbRows.length,
    skipped: 0,
    new: 0,
    newErrors: 0,
    update: 0,
    updateErrors: 0,
    unchanged: 0,
    review: 0,
    needType: 0,
    similar: 0,
    warnings: 0,
  }

  // Template codes (DLS-…) — one batch note instead of a note per row.
  let templateCodes = 0
  for (const p of parsed) {
    const before = p.notes.length
    p.notes = p.notes.filter((n) => n.code !== 'template_code')
    templateCodes += before - p.notes.length
  }

  const rows: AnalysedRow[] = parsed.map((p, i) => {
    const r = dbRows[i]
    let photoFiles: PhotoFile[] = []
    let similarTo: SimilarRef[] = []
    if (p.kind === 'new') {
      if (has(r.sheet, 'folder')) {
        if (!p.folder)
          p.errors.push({ code: 'folder_missing', text: 'Не заповнено «Папка з фото».' })
        else {
          const same = folderRows.get(nameKey(p.folder)) ?? []
          if (same.length > 1)
            p.errors.push({
              code: 'folder_twice_table',
              text: `Папка «${p.folder}» вказана в кількох рядках (${same.map((j) => `${dbRows[j].sheet}:${dbRows[j].row_number}`).join(', ')}).`,
            })
          photoFiles = photoCheck(p.folder, archives, p.errors, p.warnings)
        }
      }
      if (!p.errors.length) {
        similarTo = recent.get(similarKey(p.data.name, p.data.modelId, p.data.price)) ?? []
        if (similarTo.length)
          p.warnings.push({
            code: 'similar',
            text: `Можливо, вже імпортовано в партії від ${kyivDate(similarTo[0].batchDate)} (${similarTo.map((s) => s.sku).join(', ')}) — створюється лише після підтвердження.`,
          })
      }
      counts.new++
      if (p.errors.length) counts.newErrors++
      else {
        if (p.data.reviewReasons.length) counts.review++
        if (p.data.partTypeId == null) counts.needType++
        if (similarTo.length) counts.similar++
      }
    } else if (p.kind === 'update') {
      counts.update++
      if (p.errors.length) counts.updateErrors++
      else if (p.diff.length === 0) counts.unchanged++
    } else counts.skipped++
    if (!p.errors.length && p.warnings.length) counts.warnings++
    return {
      id: r.id,
      rowKey: keys[i],
      kind: p.kind,
      data:
        p.kind === 'new'
          ? { ...p.data, notes: p.notes }
          : p.kind === 'update'
            ? { sku: p.sku, ...p.data, notes: p.notes }
            : { notes: p.notes },
      errors: p.errors,
      warnings: p.warnings,
      folder: p.kind === 'new' ? p.folder : '',
      photoFiles,
      similarTo,
      diff: p.kind === 'update' ? p.diff : null,
      baseUpdatedAt: p.kind === 'update' ? p.baseUpdatedAt : null,
      productId: p.kind === 'update' ? p.productId : null,
    }
  })

  // Batch-level notes: the table itself, then the archives.
  const notes: ArchiveNote[] = []
  const newRows = parsed.filter((p) => p.kind === 'new')
  if (newRows.length && dbRows.some((r) => !has(r.sheet, 'folder')))
    notes.push({
      uploadId: table.id,
      fileName: table.file_name,
      text: 'У таблиці немає колонки «Папка з фото»: нові товари будуть без фото — на сайті заглушка, фото можна додати в картці.',
    })
  if (templateCodes)
    notes.push({
      uploadId: table.id,
      fileName: table.file_name,
      text: `«Артикул» у ${templateCodes} рядках — коди шаблону (DLS-…): це нові товари, артикули поставить сайт.`,
    })
  const used = new Set(wanted.map(nameKey))
  for (const a of archives) {
    const unused = [...a.index.folders.entries()]
      .filter(([k]) => !used.has(k))
      .map(([, f]) => f.name)
    if (unused.length)
      notes.push({
        uploadId: a.uploadId,
        fileName: a.fileName,
        text: `Папки без рядка в таблиці (пропущено): ${unused.slice(0, 10).join(', ')}${unused.length > 10 ? ` і ще ${unused.length - 10}` : ''}.`,
      })
    if (a.catalog.skipped.length)
      notes.push({
        uploadId: a.uploadId,
        fileName: a.fileName,
        text: `Службові файли macOS / Windows пропущено: ${a.catalog.skipped.length}.`,
      })
    if (a.index.rootFiles.length)
      notes.push({
        uploadId: a.uploadId,
        fileName: a.fileName,
        text: `Файли поза папками пропущено: ${a.index.rootFiles.length}.`,
      })
    if (a.index.clashes.length)
      notes.push({
        uploadId: a.uploadId,
        fileName: a.fileName,
        text: `Папки, що різняться лише регістром чи пробілами, об'єднано: ${a.index.clashes.join(', ')}.`,
      })
  }
  const open = uploads.filter((u) => u.kind === 'archive' && u.state === 'uploading')
  if (open.length)
    notes.push({
      uploadId: null,
      fileName: null,
      text: `Ще завантажуються: ${open.map((u) => u.file_name).join(', ')} — фото з них у перевірці не враховано.`,
    })
  return { rows, counts, notes }
}

function skuOf(raw: Record<string, string>): string {
  for (const [h, v] of Object.entries(raw)) if (commonColumn(h) === 'sku') return v
  return ''
}
