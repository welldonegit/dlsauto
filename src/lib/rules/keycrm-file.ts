/**
 * When the file «Не пов'язані з KeyCRM» may still be downloaded (batch 26.4,
 * path Б). One rule for the download route (`buildUnlinkedFile`) and for the
 * «Завантажити файл» button of the «Фіди» page — the button is shown only when
 * the route would give the file. Pure (no DB), so the client component can use
 * it.
 */

/** How long an issued file may be downloaded after its fresh reconcile. */
export const FILE_FRESH_MS = 60 * 60_000

/** The latest issued export: its id and when KeyCRM was read for it. */
export type LatestFileExport = { id: number; readAt: Date | string }

/**
 * `fresh` — the file of `exportId` can be downloaded; `superseded` — a newer
 * export exists (or none); `stale` — the reconcile is over an hour old.
 */
export type FileExportState = 'fresh' | 'superseded' | 'stale'

export function fileExportState(
  latest: LatestFileExport | null | undefined,
  exportId: number | null | undefined,
  now: number = Date.now(),
): FileExportState {
  if (!latest || exportId == null || latest.id !== exportId) return 'superseded'
  if (now - new Date(latest.readAt).getTime() > FILE_FRESH_MS) return 'stale'
  return 'fresh'
}
