/**
 * Accept one lead photo (STAGE_FORMS_24B) — the flow behind `POST
 * /api/lead-photo`, with all I/O injected so it is unit-tested. Order:
 *   1. bot trap filled → pretend success, store nothing;
 *   2. form session token and a file present → else `invalid`;
 *   3. per-IP rate limit — the leads' limiter and window, three photos' worth
 *      per lead (`lead-photo:<ip>`) → `rate_limited`;
 *   4. the session already holds 3 unattached photos → `count`;
 *   5. size ≤ 10 MB → `size`; JPEG / PNG / WebP by content → `type`;
 *   6. re-encode (sharp: shrink, strip EXIF) — undecodable → `type`;
 *   7. store in the staff-only `lead-photos` collection → `server` on failure.
 * Logs carry no personal data.
 */
import {
  LEAD_PHOTO_ATTACH_WINDOW_MS,
  LEAD_PHOTO_MAX,
  type LeadPhotoError,
  checkLeadPhoto,
  isPhotoToken,
} from './photos'
import { LEAD_RATE_LIMIT, LEAD_RATE_WINDOW_MS } from './validate'

export type LeadPhotoResult =
  | { ok: true; id: number | null }
  | { ok: false; error: LeadPhotoError | 'invalid' | 'rate_limited' | 'server' }

export type LeadPhotoFile = { size: number; bytes(): Promise<Uint8Array> }

export type LeadPhotoDeps = {
  /** Unattached photos of this token uploaded at or after `since`. */
  countPending(token: string, since: Date): Promise<number>
  /** Re-encode; throws on a file that is not a decodable image. */
  process(input: Buffer): Promise<Buffer>
  /** Save the re-encoded JPEG; returns the `lead-photos` id. */
  store(jpeg: Buffer, token: string): Promise<number>
  allow(key: string, opts: { limit: number; windowMs: number }): boolean
  ip(): Promise<string>
  log(level: 'info' | 'warn' | 'error', msg: string): void
  now?(): number
}

export async function acceptLeadPhoto(
  input: { token: unknown; website: unknown; file: LeadPhotoFile | null },
  deps: LeadPhotoDeps,
): Promise<LeadPhotoResult> {
  if (typeof input.website === 'string' && input.website.trim() !== '') {
    deps.log('warn', 'lead photo trap filled — dropped')
    return { ok: true, id: null }
  }
  if (!isPhotoToken(input.token) || !input.file) return { ok: false, error: 'invalid' }
  const token = input.token
  const file = input.file
  const now = deps.now?.() ?? Date.now()

  const ip = await deps.ip()
  if (
    !deps.allow(`lead-photo:${ip}`, {
      limit: LEAD_RATE_LIMIT * LEAD_PHOTO_MAX,
      windowMs: LEAD_RATE_WINDOW_MS,
    })
  ) {
    deps.log('warn', 'lead photo rate-limited')
    return { ok: false, error: 'rate_limited' }
  }

  let already: number
  try {
    already = await deps.countPending(token, new Date(now - LEAD_PHOTO_ATTACH_WINDOW_MS))
  } catch {
    deps.log('error', 'lead photo count failed')
    return { ok: false, error: 'server' }
  }

  // Size and count first — a too-large file is never read into memory.
  const pre = checkLeadPhoto({ size: file.size, head: new Uint8Array(0), already })
  if (!pre.ok && pre.error !== 'type') return pre
  const bytes = await file.bytes()
  const check = checkLeadPhoto({ size: bytes.length, head: bytes.subarray(0, 16), already })
  if (!check.ok) {
    deps.log('info', `lead photo rejected: ${check.error}`)
    return check
  }

  let jpeg: Buffer
  try {
    jpeg = await deps.process(Buffer.from(bytes))
  } catch {
    deps.log('info', 'lead photo rejected: not decodable')
    return { ok: false, error: 'type' }
  }

  try {
    const id = await deps.store(jpeg, token)
    deps.log('info', `lead photo ${id} stored (${check.kind})`)
    return { ok: true, id }
  } catch {
    deps.log('error', 'lead photo store failed')
    return { ok: false, error: 'server' }
  }
}
