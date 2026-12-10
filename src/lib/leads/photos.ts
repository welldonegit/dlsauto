/**
 * Lead photos («Запитати про деталь», STAGE_FORMS_24B, owner 10.12) — the pure
 * rules, shared by the upload route, `submitLead`, the worker clean-up and the
 * form's own pre-check. No I/O here.
 *
 * - Up to {@link LEAD_PHOTO_MAX} files per lead, each ≤ {@link LEAD_PHOTO_MAX_BYTES};
 *   JPEG, PNG or WebP, recognised by the file's first bytes, never by its name
 *   or the browser's MIME type. (HEIC is not accepted — the bundled sharp cannot
 *   decode it, owner 10.12; iPhone Safari hands JPEG to a field that does not
 *   ask for HEIC.)
 * - A photo is uploaded before the lead exists, tagged with the form session's
 *   random token. `submitLead` attaches only photos with the same token, not yet
 *   attached and uploaded at most {@link LEAD_PHOTO_ATTACH_WINDOW_MS} ago.
 * - An unattached photo older than that window can never be attached, so the
 *   worker deletes it (hourly — gone within two hours, well under a day).
 */

export const LEAD_PHOTO_MAX = 3
export const LEAD_PHOTO_MAX_BYTES = 10 * 1024 * 1024
export const LEAD_PHOTO_ATTACH_WINDOW_MS = 60 * 60_000
/** Longest side of the stored (re-encoded) photo, px. */
export const LEAD_PHOTO_MAX_SIDE = 2048

export type LeadPhotoKind = 'jpeg' | 'png' | 'webp'
export type LeadPhotoError = 'type' | 'size' | 'count'

const startsWith = (b: Uint8Array, sig: number[], at = 0) =>
  b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v)

/** Image kind from the file's first bytes (magic numbers), or null. */
export function sniffImageType(bytes: Uint8Array): LeadPhotoKind | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg'
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  // RIFF....WEBP
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8))
    return 'webp'
  return null
}

/**
 * One file against the rules. `already` — photos this form session has already
 * uploaded (and not attached); the 4th is refused.
 */
export function checkLeadPhoto(file: {
  size: number
  head: Uint8Array
  already: number
}): { ok: true; kind: LeadPhotoKind } | { ok: false; error: LeadPhotoError } {
  if (file.already >= LEAD_PHOTO_MAX) return { ok: false, error: 'count' }
  if (file.size > LEAD_PHOTO_MAX_BYTES) return { ok: false, error: 'size' }
  const kind = sniffImageType(file.head)
  if (!kind) return { ok: false, error: 'type' }
  return { ok: true, kind }
}

const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The form session token: a UUID (crypto.randomUUID on the client). */
export function isPhotoToken(v: unknown): v is string {
  return typeof v === 'string' && TOKEN_RE.test(v)
}

export type LeadPhotoRow = {
  id: number
  formToken?: string | null
  lead?: unknown
  createdAt: string
}

const isAttached = (p: LeadPhotoRow) => p.lead != null && p.lead !== ''

/** May this uploaded photo join a lead sent now with this token? */
export function isPhotoAttachable(p: LeadPhotoRow, token: string, now: number): boolean {
  if (!isPhotoToken(token) || p.formToken !== token || isAttached(p)) return false
  const at = Date.parse(p.createdAt)
  return Number.isFinite(at) && at <= now && now - at <= LEAD_PHOTO_ATTACH_WINDOW_MS
}

/** The photos to attach: requested ids that pass {@link isPhotoAttachable}, max 3. */
export function pickAttachable(
  rows: LeadPhotoRow[],
  ids: number[],
  token: string,
  now: number,
): number[] {
  const want = new Set(ids)
  return rows
    .filter((p) => want.has(p.id) && isPhotoAttachable(p, token, now))
    .map((p) => p.id)
    .slice(0, LEAD_PHOTO_MAX)
}

/** An unattached photo past the attach window — the worker deletes it. */
export function isOrphanExpired(p: LeadPhotoRow, now: number): boolean {
  if (isAttached(p)) return false
  const at = Date.parse(p.createdAt)
  return Number.isFinite(at) && now - at > LEAD_PHOTO_ATTACH_WINDOW_MS
}

/** Cut-off for the worker's query: unattached photos created before this. */
export function orphanCutoff(now: number): Date {
  return new Date(now - LEAD_PHOTO_ATTACH_WINDOW_MS)
}
