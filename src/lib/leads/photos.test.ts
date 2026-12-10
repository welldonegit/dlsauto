import sharp from 'sharp'
import { beforeEach, describe, expect, it } from 'vitest'

import { __resetRateLimit, checkRateLimit } from '@/lib/rate-limit'

import { reencodeLeadPhoto } from './photo-process'
import { type LeadPhotoDeps, acceptLeadPhoto } from './photo-upload'
import {
  LEAD_PHOTO_ATTACH_WINDOW_MS,
  LEAD_PHOTO_MAX_BYTES,
  type LeadPhotoRow,
  checkLeadPhoto,
  isOrphanExpired,
  isPhotoAttachable,
  pickAttachable,
  sniffImageType,
} from './photos'

const TOKEN = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e'
const OTHER = '00000000-0000-4000-8000-000000000000'
const NOW = Date.parse('2026-12-10T12:00:00Z')

const png = () =>
  sharp({ create: { width: 8, height: 6, channels: 3, background: '#808080' } })
    .png()
    .toBuffer()
const pdf = Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj<<>>endobj\n')

function deps(over: Partial<LeadPhotoDeps> = {}) {
  const stored: Buffer[] = []
  const d: LeadPhotoDeps = {
    countPending: async () => 0,
    process: reencodeLeadPhoto,
    store: async (jpeg) => {
      stored.push(jpeg)
      return stored.length
    },
    allow: checkRateLimit,
    ip: async () => '203.0.113.7',
    log: () => {},
    now: () => NOW,
    ...over,
  }
  return { d, stored }
}

const fileOf = (buf: Buffer, size = buf.length) => ({
  size,
  bytes: async () => new Uint8Array(buf),
})

describe('lead photo: type by content', () => {
  it('recognises JPEG, PNG, WebP by their first bytes', async () => {
    expect(sniffImageType(new Uint8Array(await png()))).toBe('png')
    const jpg = await sharp(await png())
      .jpeg()
      .toBuffer()
    expect(sniffImageType(new Uint8Array(jpg))).toBe('jpeg')
    const webp = await sharp(await png())
      .webp()
      .toBuffer()
    expect(sniffImageType(new Uint8Array(webp))).toBe('webp')
    expect(sniffImageType(new Uint8Array(pdf))).toBeNull()
  })
})

describe('acceptLeadPhoto', () => {
  beforeEach(() => __resetRateLimit())

  it('a valid file is re-encoded to JPEG without EXIF and stored', async () => {
    const withExif = await sharp(await png())
      .jpeg()
      .withExifMerge({ IFD0: { Make: 'TestCam', Copyright: 'secret' } })
      .toBuffer()
    expect((await sharp(withExif).metadata()).exif).toBeDefined()
    const { d, stored } = deps()
    const r = await acceptLeadPhoto({ token: TOKEN, website: '', file: fileOf(withExif) }, d)
    expect(r).toEqual({ ok: true, id: 1 })
    const meta = await sharp(stored[0]).metadata()
    expect(meta.format).toBe('jpeg')
    expect(meta.exif).toBeUndefined()
  })

  it('a file with a foreign extension is judged by content: a PDF named .jpg → type', async () => {
    const { d, stored } = deps()
    const r = await acceptLeadPhoto({ token: TOKEN, website: '', file: fileOf(pdf) }, d)
    expect(r).toEqual({ ok: false, error: 'type' })
    expect(stored).toHaveLength(0)
  })

  it('a too large file → size, never read', async () => {
    let read = false
    const { d } = deps()
    const r = await acceptLeadPhoto(
      {
        token: TOKEN,
        website: '',
        file: {
          size: LEAD_PHOTO_MAX_BYTES + 1,
          bytes: async () => {
            read = true
            return new Uint8Array(0)
          },
        },
      },
      d,
    )
    expect(r).toEqual({ ok: false, error: 'size' })
    expect(read).toBe(false)
  })

  it('the fourth file of a form session → count', async () => {
    const { d, stored } = deps({ countPending: async () => 3 })
    const r = await acceptLeadPhoto({ token: TOKEN, website: '', file: fileOf(await png()) }, d)
    expect(r).toEqual({ ok: false, error: 'count' })
    expect(stored).toHaveLength(0)
    expect(
      checkLeadPhoto({ size: 1, head: new Uint8Array([0xff, 0xd8, 0xff]), already: 2 }),
    ).toEqual({
      ok: true,
      kind: 'jpeg',
    })
  })

  it('bot trap → success, nothing stored; bad token → invalid', async () => {
    const { d, stored } = deps()
    expect(
      await acceptLeadPhoto({ token: TOKEN, website: 'x', file: fileOf(await png()) }, d),
    ).toEqual({ ok: true, id: null })
    expect(
      await acceptLeadPhoto({ token: 'nope', website: '', file: fileOf(await png()) }, d),
    ).toEqual({ ok: false, error: 'invalid' })
    expect(stored).toHaveLength(0)
  })

  it('rate limit per IP — the leads window, three photos per lead', async () => {
    const { d } = deps({ process: async (b) => b, store: async () => 1 })
    const buf = await png()
    for (let i = 0; i < 15; i++) {
      expect((await acceptLeadPhoto({ token: TOKEN, website: '', file: fileOf(buf) }, d)).ok).toBe(
        true,
      )
    }
    expect(await acceptLeadPhoto({ token: TOKEN, website: '', file: fileOf(buf) }, d)).toEqual({
      ok: false,
      error: 'rate_limited',
    })
  })
})

describe('attaching to a lead and clean-up', () => {
  const row = (over: Partial<LeadPhotoRow> = {}): LeadPhotoRow => ({
    id: 1,
    formToken: TOKEN,
    lead: null,
    createdAt: new Date(NOW - 10 * 60_000).toISOString(),
    ...over,
  })

  it('only the same session token, not attached, uploaded within the hour', () => {
    expect(isPhotoAttachable(row(), TOKEN, NOW)).toBe(true)
    expect(isPhotoAttachable(row(), OTHER, NOW)).toBe(false)
    expect(isPhotoAttachable(row({ lead: 5 }), TOKEN, NOW)).toBe(false)
    const old = new Date(NOW - LEAD_PHOTO_ATTACH_WINDOW_MS - 1).toISOString()
    expect(isPhotoAttachable(row({ createdAt: old }), TOKEN, NOW)).toBe(false)
  })

  it('picks at most three requested ids that pass', () => {
    const rows = [1, 2, 3, 4].map((id) => row({ id }))
    rows.push(row({ id: 9, formToken: OTHER }))
    expect(pickAttachable(rows, [1, 2, 3, 4, 9], TOKEN, NOW)).toEqual([1, 2, 3])
    expect(pickAttachable(rows, [9], TOKEN, NOW)).toEqual([])
  })

  it('an unattached photo past the window is an orphan; attached ones never are', () => {
    const old = new Date(NOW - LEAD_PHOTO_ATTACH_WINDOW_MS - 1).toISOString()
    expect(isOrphanExpired(row({ createdAt: old }), NOW)).toBe(true)
    expect(isOrphanExpired(row(), NOW)).toBe(false)
    expect(isOrphanExpired(row({ createdAt: old, lead: 3 }), NOW)).toBe(false)
    // Deleted within a day: the worker runs hourly, the window is an hour.
    expect(LEAD_PHOTO_ATTACH_WINDOW_MS * 2).toBeLessThanOrEqual(24 * 60 * 60_000)
  })
})
