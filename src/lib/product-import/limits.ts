/**
 * Limits of «Імпорт товарів» (batch 26, ARCH §9, owner 13.12, В6). The server
 * is 2 CPU / 6 GB / 100 GB; numbers are sized for that and for a client batch
 * of ~60 rows a month.
 */
const MB = 1024 * 1024
const GB = 1024 * MB

export const IMPORT_LIMITS = {
  /** One part of a chunked upload — below the 11 MB proxy body limit. */
  chunkBytes: 8 * MB,
  /** Bytes of the file start hashed by the browser for the fingerprint. */
  headBytes: 4 * MB,
  tableBytes: 10 * MB,
  tableRows: 2000,
  archiveBytes: 2 * GB,
  archivesPerBatch: 3,
  archivesTotalBytes: 4 * GB,
  /** Entries in all archives of a batch (folders included). */
  entriesPerBatch: 5000,
  entryUnpackedBytes: 40 * MB,
  unpackedTotalBytes: 8 * GB,
  /** uncompressed / compressed above this — a zip bomb, the archive is refused. */
  maxRatio: 200,
  /** Free disk before accepting an upload: its size plus this reserve. */
  freeReserveBytes: 5 * GB,
  /** Free disk before photo processing (26.2b). */
  freeForPhotosBytes: 2 * GB,
  /** Photos processed at once (sharp, one thread each — 26.2b). */
  photoConcurrency: 2,
  /** Photo resolution cap (sharp `limitInputPixels`, 26.2b). */
  photoPixels: 60_000_000,
  /** A batch without any action this long is «завис» for the admin. */
  staleMs: 60 * 60_000,
  /** An unfinished upload left this long is removed by the worker. */
  abandonedUploadMs: 48 * 60 * 60_000,
  /** A «checking» upload older than this was cut by a restart — checked again. */
  checkTimeoutMs: 15 * 60_000,
} as const
