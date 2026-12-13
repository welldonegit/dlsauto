import { mkdir, rm, statfs } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

/**
 * Where import files live (batch 26, ARCH §9): `IMPORT_DIR/<batchId>/`, one
 * folder per batch, `<uploadId>.part` per file. Server: a bind-mount shared by
 * web and worker (`/data/imports`), outside the media folder. Unset →
 * `~/dls-imports`, for local dev only (outside the repo tree — Turbopack; not the
 * OS temp dir — a small tmpfs in the devcontainer): production refuses imports
 * without it (web and worker would not share the files).
 */
export class ImportDirMissing extends Error {
  constructor() {
    super('IMPORT_DIR не задано — імпорт на сервері неможливий.')
  }
}

export function importRoot(): string {
  const dir = process.env.IMPORT_DIR?.trim()
  if (dir) return path.resolve(dir)
  if (process.env.NODE_ENV === 'production') throw new ImportDirMissing()
  return path.join(os.homedir(), 'dls-imports')
}

/** Folder of one batch. Ids are integers — never a path from the user. */
export function batchDir(batchId: number): string {
  if (!Number.isSafeInteger(batchId) || batchId <= 0) throw new Error(`bad batch id ${batchId}`)
  return path.join(importRoot(), String(batchId))
}

/** File of one upload inside its batch folder. */
export function uploadPath(batchId: number, uploadId: number): string {
  if (!Number.isSafeInteger(uploadId) || uploadId <= 0) throw new Error(`bad upload id ${uploadId}`)
  return path.join(batchDir(batchId), `${uploadId}.part`)
}

export async function ensureBatchDir(batchId: number): Promise<string> {
  const dir = batchDir(batchId)
  await mkdir(dir, { recursive: true, mode: 0o750 })
  return dir
}

/** Remove a batch's folder with everything in it (cancel, clean-up). */
export async function removeBatchDir(batchId: number): Promise<void> {
  await rm(batchDir(batchId), { recursive: true, force: true })
}

/** Free bytes on the import volume. */
export async function freeBytes(): Promise<number> {
  const root = importRoot()
  await mkdir(root, { recursive: true, mode: 0o750 })
  const s = await statfs(root)
  return Number(s.bavail) * Number(s.bsize)
}
