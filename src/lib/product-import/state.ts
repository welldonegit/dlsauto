import type { Payload } from 'payload'

import { analysisSignature, type AnalysisCounts, type ArchiveNote, type PhotoFile } from './analyze'
import type { ArchiveCatalog } from './archive'
import { commonColumn } from './columns'
import { findRowFolder, indexFolders, type FolderIndex } from './folders'
import { priceText, type DiffLine, type Msg } from './parse'
import { positionLabel, type Position } from '@/lib/rules/position'
import {
  countAwaiting,
  loadDrafts,
  loadKeycrmIssues,
  type DraftView,
  type KeycrmIssueView,
} from './publish'
import { pool, isStale } from './service'

/**
 * What the «Імпорт товарів» page shows (session 26.1): the active batch with its
 * files and their check results, the table rows as read, the archive folders,
 * and the recent batches. Everything comes from the DB — the page polls it.
 */

export type UploadView = {
  id: number
  kind: 'table' | 'archive'
  fileName: string
  size: number
  receivedBytes: number
  state: string
  rejectReason: string | null
  /** Archive: folders by name, photo / defect counts, problem files. */
  archive?: {
    wrapper: string | null
    folders: { name: string; photos: number; defects: number; heic: number; other: number }[]
    rootFiles: number
    nested: number
    skipped: number
    clashes: string[]
    cp866: boolean
  }
  /** Table: template and sheets. */
  table?: { template: string | null; sheets: { name: string; rows: number }[] }
}

export type RowView = {
  id: number
  sheet: string
  rowNumber: number
  sku: string
  folder: string
  name: string
  model: string
  price: string
  /** Photos found in the archives for «Папка з фото» (null — no folder / no archive yet). */
  photos: number | null
  /** The check (26.2a); null until the batch is analysed. */
  check: RowCheck | null
  /** What was done (26.2b). */
  outcome: string | null
  outcomeText: string | null
  product: { id: number; sku: string } | null
  /** Photo queue of the created product. */
  photoQueue: PhotoProgress | null
}

export type PhotoProgress = {
  total: number
  done: number
  failed: number
  /** The main photo: queued / processing / done / error. */
  main: string | null
  errors: string[]
}

export type RowCheck = {
  kind: 'new' | 'update' | 'skip'
  errors: Msg[]
  warnings: Msg[]
  notes: Msg[]
  /** New row: type · side, category from the type; «на перевірку». */
  type: string | null
  position: string | null
  review: boolean
  /** Main photo file name. */
  mainPhoto: string | null
  defects: number
  /** Update: «поточне → нове» (empty — no changes, skipped). */
  diff: DiffLine[] | null
  similar: boolean
  /** New row without a type — the manager picks one (В16). */
  needType: boolean
  manualTypeId: number | null
}

export type BatchView = {
  id: number
  status: string
  active: boolean
  stale: boolean
  authorId: number | null
  authorName: string | null
  createdAt: string
  lastActivityAt: string | null
  template: string | null
  uploads: UploadView[]
  rows: RowView[]
  /** The batch check: null — not yet (no checked table, or a file is being checked). */
  analysis: { at: string; counts: AnalysisCounts; current: boolean } | null
  archiveNotes: ArchiveNote[]
  newArrivals: boolean
}

export type HistoryItem = {
  id: number
  status: string
  createdAt: string
  authorName: string | null
  rows: number
  created: number
  updated: number
  errors: number
  photos: { total: number; done: number; failed: number }
  /** Drafts of the batch that may still be removed. */
  drafts: number
  /** 26.4: products of the batch published at least once / waiting for KeyCRM / linked. */
  published: number
  awaiting: number
  linked: number
  /** Photos that failed: «Аркуш:рядок файл — причина». */
  photoErrors: string[]
}

export type ImportState = {
  batch: BatchView | null
  history: HistoryItem[]
  /** Part types for a row whose type was not recognized (В16). */
  partTypes: { id: number; name: string }[]
  /** Publishing (26.3): drafts with readiness, «Не передано в KeyCRM», the switch. */
  publishing: PublishingState
}

export type PublishingState = {
  drafts: DraftView[]
  issues: KeycrmIssueView[]
  /** Published, waiting for KeyCRM, no reason yet. */
  awaiting: number
}

async function loadPublishing(payload: Payload): Promise<PublishingState> {
  const [drafts, issues, awaiting] = await Promise.all([
    loadDrafts(payload),
    loadKeycrmIssues(payload),
    countAwaiting(payload),
  ])
  return { drafts, issues, awaiting }
}

type DbUpload = {
  id: number
  kind: 'table' | 'archive'
  file_name: string
  size: string
  received_bytes: string
  state: string
  reject_reason: string | null
  catalog: unknown
}

type DbRow = {
  id: number
  outcome: string | null
  outcome_text: string | null
  product_id: number | null
  product_sku: string | null
  sheet: string
  row_number: string
  raw: Record<string, string>
  kind: 'new' | 'update' | 'skip' | null
  data: {
    partTypeName?: string | null
    position?: Position | null
    reviewReasons?: string[]
    notes?: Msg[]
    partTypeId?: number | null
    manualTypeId?: number | null
  } | null
  errors: Msg[] | null
  warnings: Msg[] | null
  photo_files: PhotoFile[] | null
  diff: DiffLine[] | null
  similar_to: unknown[] | null
}

function rowCheck(r: DbRow): RowCheck | null {
  if (r.kind !== 'new' && r.kind !== 'update' && r.kind !== 'skip') return null
  const d = r.data ?? {}
  const main = r.photo_files?.find((f) => f.role === 'main')
  return {
    kind: r.kind,
    errors: r.errors ?? [],
    warnings: r.warnings ?? [],
    notes: d.notes ?? [],
    type: d.partTypeName ?? null,
    position: d.position && d.position !== 'none' ? positionLabel(d.position, 'uk') : null,
    review: (d.reviewReasons ?? []).length > 0,
    mainPhoto: main ? (main.path.split('/').pop() ?? main.path) : null,
    defects: r.photo_files?.filter((f) => f.role === 'defect').length ?? 0,
    diff: r.kind === 'update' ? (r.diff ?? []) : null,
    similar: (r.similar_to ?? []).length > 0,
    needType: r.kind === 'new' && !(r.errors ?? []).length && d.partTypeId == null,
    manualTypeId: d.manualTypeId ?? null,
  }
}

function rawValue(raw: Record<string, string>, key: ReturnType<typeof commonColumn>): string {
  for (const [h, v] of Object.entries(raw)) if (commonColumn(h) === key) return v
  return ''
}

function archiveView(index: FolderIndex, catalog: ArchiveCatalog): UploadView['archive'] {
  const folders = [...index.folders.values()].map((f) => ({
    name: f.name,
    photos: f.photos.length,
    defects: f.defects.length,
    heic: [...f.photos, ...f.defects].filter((p) => p.kind === 'heic').length,
    other: [...f.photos, ...f.defects].filter((p) => p.kind === 'other').length,
  }))
  return {
    wrapper: index.wrapper,
    folders,
    rootFiles: index.rootFiles.length,
    nested: [...index.folders.values()].reduce((s, f) => s + f.nested.length, 0),
    skipped: catalog.skipped.length,
    clashes: index.clashes,
    cp866: Boolean(catalog.encodings.cp866),
  }
}

export async function loadImportState(payload: Payload): Promise<ImportState> {
  const db = pool(payload)
  const b = await db.query<{
    id: number
    status: string
    active: boolean
    author_id: number | null
    author_name: string | null
    created_at: Date
    last_activity_at: Date | null
    template: string | null
    totals: {
      analysis?: { sig: string; at: string; counts: AnalysisCounts } | null
      recheck?: number
    } | null
    archive_notes: ArchiveNote[] | null
    new_arrivals: boolean | null
  }>(
    `SELECT b.*, u.name AS author_name FROM import_batches b
     LEFT JOIN users u ON u.id = b.author_id WHERE b.active LIMIT 1`,
  )
  const history = await db.query<{
    id: number
    status: string
    created_at: Date
    author_name: string | null
    rows: string
    created: string
    updated: string
    errors: string
    ph_total: string
    ph_done: string
    ph_failed: string
    drafts: string
    published: string
    awaiting: string
    linked: string
  }>(
    `SELECT b.id, b.status, b.created_at, u.name AS author_name,
       (SELECT count(*) FROM import_rows r WHERE r.batch_id = b.id) AS rows,
       (SELECT count(*) FROM import_rows r WHERE r.batch_id = b.id AND r.outcome = 'created') AS created,
       (SELECT count(*) FROM import_rows r WHERE r.batch_id = b.id AND r.outcome = 'updated') AS updated,
       (SELECT count(*) FROM import_rows r WHERE r.batch_id = b.id
          AND (coalesce(jsonb_array_length(r.errors), 0) > 0 OR r.outcome = 'error')) AS errors,
       (SELECT count(*) FROM import_photos p WHERE p.batch_id = b.id) AS ph_total,
       (SELECT count(*) FROM import_photos p WHERE p.batch_id = b.id AND p.state = 'done') AS ph_done,
       (SELECT count(*) FROM import_photos p WHERE p.batch_id = b.id AND p.state = 'error') AS ph_failed,
       (SELECT count(*) FROM products p WHERE p.import_batch_id = b.id AND p.lifecycle = 'draft'
          AND p.first_published_at IS NULL AND p.keycrm_offer_id IS NULL) AS drafts,
       (SELECT count(*) FROM products p WHERE p.import_batch_id = b.id
          AND p.first_published_at IS NOT NULL) AS published,
       (SELECT count(*) FROM products p WHERE p.import_batch_id = b.id
          AND p.lifecycle = 'awaiting_keycrm') AS awaiting,
       (SELECT count(*) FROM products p WHERE p.import_batch_id = b.id
          AND p.keycrm_offer_id IS NOT NULL) AS linked
     FROM import_batches b LEFT JOIN users u ON u.id = b.author_id
     WHERE NOT b.active ORDER BY b.created_at DESC LIMIT 20`,
  )
  const historyItems = history.rows.map((h) => ({
    id: h.id,
    status: h.status,
    createdAt: h.created_at.toISOString(),
    authorName: h.author_name,
    rows: Number(h.rows),
    created: Number(h.created),
    updated: Number(h.updated),
    errors: Number(h.errors),
    photos: { total: Number(h.ph_total), done: Number(h.ph_done), failed: Number(h.ph_failed) },
    drafts: Number(h.drafts),
    published: Number(h.published),
    awaiting: Number(h.awaiting),
    linked: Number(h.linked),
    photoErrors: [] as string[],
  }))
  if (historyItems.length) {
    const errs = await db.query<{
      batch_id: number
      sheet: string | null
      row_number: string | null
      entry_name: string
      error: string | null
    }>(
      `SELECT p.batch_id, r.sheet, r.row_number, p.entry_name, p.error
       FROM import_photos p LEFT JOIN import_rows r ON r.id = p.row_id
       WHERE p.state = 'error' AND p.batch_id = ANY($1::int[]) ORDER BY p.id LIMIT 500`,
      [historyItems.map((h) => h.id)],
    )
    for (const e of errs.rows) {
      const h = historyItems.find((x) => x.id === e.batch_id)
      if (h && h.photoErrors.length < 50)
        h.photoErrors.push(
          `${e.sheet ?? '?'}:${e.row_number ?? '?'} ${e.entry_name.split('/').pop()} — ${e.error ?? 'помилка'}`,
        )
    }
  }
  const types = await db.query<{ id: number; name: string }>(
    // uk row of the localized name (STAGE_RU_3): the import works in uk only.
    `SELECT p.id, l.name FROM part_types p
       JOIN part_types_locales l ON l._parent_id = p.id AND l._locale = 'uk'
     ORDER BY l.name`,
  )
  const partTypes = types.rows
  const publishing = await loadPublishing(payload)
  const batch = b.rows[0]
  if (!batch) return { batch: null, history: historyItems, partTypes, publishing }

  const [uploads, rows] = await Promise.all([
    db.query<DbUpload>(
      `SELECT id, kind, file_name, size, received_bytes, state, reject_reason, catalog
       FROM import_uploads WHERE batch_id = $1 ORDER BY id`,
      [batch.id],
    ),
    db.query<DbRow>(
      `SELECT r.id, r.sheet, r.row_number, r.raw, r.kind, r.data, r.errors, r.warnings,
              r.photo_files, r.diff, r.similar_to, r.outcome, r.outcome_text, r.product_id,
              p.sku AS product_sku
       FROM import_rows r LEFT JOIN products p ON p.id = r.product_id
       WHERE r.batch_id = $1 ORDER BY r.id`,
      [batch.id],
    ),
  ])
  const photoRows = await db.query<{
    row_id: number
    role: string
    state: string
    error: string | null
    entry_name: string
  }>(`SELECT row_id, role, state, error, entry_name FROM import_photos WHERE batch_id = $1`, [
    batch.id,
  ])
  const queue = new Map<number, PhotoProgress>()
  for (const p of photoRows.rows) {
    const q = queue.get(p.row_id) ?? { total: 0, done: 0, failed: 0, main: null, errors: [] }
    q.total++
    if (p.state === 'done') q.done++
    if (p.state === 'error') {
      q.failed++
      q.errors.push(`${p.entry_name.split('/').pop()}: ${p.error ?? 'помилка'}`)
    }
    if (p.role === 'main') q.main = p.state
    queue.set(p.row_id, q)
  }
  const folderNames = rows.rows.map((r) => rawValue(r.raw, 'folder')).filter(Boolean)
  const indexes: FolderIndex[] = []
  const uploadViews: UploadView[] = uploads.rows.map((u) => {
    const view: UploadView = {
      id: u.id,
      kind: u.kind,
      fileName: u.file_name,
      size: Number(u.size),
      receivedBytes: Number(u.received_bytes),
      state: u.state,
      rejectReason: u.reject_reason,
    }
    if (u.state === 'complete' && u.kind === 'archive' && u.catalog) {
      const catalog = u.catalog as ArchiveCatalog
      const index = indexFolders(catalog.files, folderNames.length ? folderNames : null)
      indexes.push(index)
      view.archive = archiveView(index, catalog)
    }
    if (u.state === 'complete' && u.kind === 'table' && u.catalog) {
      const c = u.catalog as { sheets?: { name: string; rows: number }[] }
      view.table = { template: batch.template, sheets: c.sheets ?? [] }
    }
    return view
  })

  const rowViews: RowView[] = rows.rows.map((r) => {
    const folder = rawValue(r.raw, 'folder')
    let photos: number | null = null
    if (folder && indexes.length) {
      photos = 0
      for (const idx of indexes) {
        const f = findRowFolder(idx, folder)
        if (f) photos += f.photos.length
      }
    }
    return {
      id: r.id,
      sheet: r.sheet,
      rowNumber: Number(r.row_number),
      sku: rawValue(r.raw, 'sku'),
      folder,
      name: rawValue(r.raw, 'name'),
      model: rawValue(r.raw, 'model'),
      price: priceText(rawValue(r.raw, 'price')),
      photos: r.photo_files ? r.photo_files.filter((f) => f.role !== 'defect').length : photos,
      check: rowCheck(r),
      outcome: r.outcome,
      outcomeText: r.outcome_text,
      product:
        r.product_id != null && r.product_sku ? { id: r.product_id, sku: r.product_sku } : null,
      photoQueue: queue.get(r.id) ?? null,
    }
  })

  return {
    batch: {
      id: batch.id,
      status: batch.status,
      active: batch.active,
      stale: isStale(batch.last_activity_at),
      authorId: batch.author_id,
      authorName: batch.author_name,
      createdAt: batch.created_at.toISOString(),
      lastActivityAt: batch.last_activity_at?.toISOString() ?? null,
      template: batch.template,
      uploads: uploadViews,
      rows: rowViews,
      analysis: batch.totals?.analysis
        ? {
            at: batch.totals.analysis.at,
            counts: batch.totals.analysis.counts,
            current:
              batch.totals.analysis.sig ===
              analysisSignature(uploads.rows, batch.totals.recheck ?? 0),
          }
        : null,
      archiveNotes: batch.archive_notes ?? [],
      newArrivals: batch.new_arrivals !== false,
    },
    history: historyItems,
    partTypes,
    publishing,
  }
}
