import type { Payload } from 'payload'

import { analysisSignature, type AnalysisCounts, type ArchiveNote, type PhotoFile } from './analyze'
import type { ArchiveCatalog } from './archive'
import { commonColumn } from './columns'
import { findRowFolder, indexFolders, type FolderIndex } from './folders'
import type { DiffLine, Msg } from './parse'
import { positionLabel, type Position } from '@/lib/rules/position'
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
}

export type HistoryItem = {
  id: number
  status: string
  createdAt: string
  authorName: string | null
  rows: number
}

export type ImportState = { batch: BatchView | null; history: HistoryItem[] }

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
  sheet: string
  row_number: string
  raw: Record<string, string>
  kind: 'new' | 'update' | 'skip' | null
  data: {
    partTypeName?: string | null
    position?: Position | null
    reviewReasons?: string[]
    notes?: Msg[]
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
    position: d.position && d.position !== 'none' ? positionLabel(d.position) : null,
    review: (d.reviewReasons ?? []).length > 0,
    mainPhoto: main ? (main.path.split('/').pop() ?? main.path) : null,
    defects: r.photo_files?.filter((f) => f.role === 'defect').length ?? 0,
    diff: r.kind === 'update' ? (r.diff ?? []) : null,
    similar: (r.similar_to ?? []).length > 0,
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
  }>(
    `SELECT b.id, b.status, b.created_at, u.name AS author_name,
       (SELECT count(*) FROM import_rows r WHERE r.batch_id = b.id) AS rows
     FROM import_batches b LEFT JOIN users u ON u.id = b.author_id
     WHERE NOT b.active ORDER BY b.created_at DESC LIMIT 20`,
  )
  const historyItems = history.rows.map((h) => ({
    id: h.id,
    status: h.status,
    createdAt: h.created_at.toISOString(),
    authorName: h.author_name,
    rows: Number(h.rows),
  }))
  const batch = b.rows[0]
  if (!batch) return { batch: null, history: historyItems }

  const [uploads, rows] = await Promise.all([
    db.query<DbUpload>(
      `SELECT id, kind, file_name, size, received_bytes, state, reject_reason, catalog
       FROM import_uploads WHERE batch_id = $1 ORDER BY id`,
      [batch.id],
    ),
    db.query<DbRow>(
      `SELECT sheet, row_number, raw, kind, data, errors, warnings, photo_files, diff, similar_to
       FROM import_rows WHERE batch_id = $1 ORDER BY id`,
      [batch.id],
    ),
  ])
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
      sheet: r.sheet,
      rowNumber: Number(r.row_number),
      sku: rawValue(r.raw, 'sku'),
      folder,
      name: rawValue(r.raw, 'name'),
      model: rawValue(r.raw, 'model'),
      price: rawValue(r.raw, 'price'),
      photos: r.photo_files ? r.photo_files.filter((f) => f.role !== 'defect').length : photos,
      check: rowCheck(r),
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
    },
    history: historyItems,
  }
}
