import { describe, expect, it, vi } from 'vitest'

import { sendTelegramMessage, sendTelegramPhotos } from '@/integrations/telegram'
import { enqueueTelegram, outboxKey, type OutboxNewRow } from '@/lib/telegram/outbox'

import {
  type LeadPhotosIo,
  type OutboxDeps,
  LEAD_PHOTOS_KIND,
  prepareLeadPhotos,
  runTelegramOutbox,
} from './telegram'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

/**
 * Lead photos in the managers' chat (owner 14.12): the outbox in memory, the
 * Bot API replaced by a fetch stub — the requests are the real multipart ones.
 */
const CFG = { token: 'T0KEN', chatId: '-100' }
const ENV = {
  TELEGRAM_BOT_TOKEN: 'T0KEN',
  TELEGRAM_CHAT_ID: '-100',
} as unknown as NodeJS.ProcessEnv
const T0 = new Date('2026-12-14T12:00:00Z')

type Row = Omit<OutboxNewRow, 'status'> & {
  id: number
  createdAt: string
  status: 'pending' | 'sent' | 'failed'
  sentAt?: Date
  failedAt?: Date
  lastError?: string
}

type Call = { method: string; form: FormData }

function world(opts: { photos: number; missing?: number[]; replies?: number[] }) {
  let clock = T0
  const rows: Row[] = []
  const calls: Call[] = []
  const replies = [...(opts.replies ?? [])]
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ method: url.split('/').pop() ?? '', form: init?.body as FormData })
    const status = replies.shift() ?? 200
    return new Response(
      JSON.stringify(status === 200 ? { ok: true, result: [] } : { ok: false, description: 'x' }),
      { status },
    )
  })
  const db = {
    async create({ data }: { collection: 'telegram-messages'; data: OutboxNewRow }) {
      if (rows.some((r) => r.key === data.key)) throw new Error('duplicate key')
      rows.push({ ...data, id: rows.length + 1, createdAt: clock.toISOString() })
    },
  }
  const photoIds = Array.from({ length: opts.photos }, (_, i) => 7 + i)
  const io: LeadPhotosIo = {
    async message(leadId) {
      const r = rows.find((x) => x.key === outboxKey('lead', leadId))
      return r ? { status: r.status, nextAttemptAt: r.nextAttemptAt } : null
    },
    async photos() {
      return photoIds.map((id) => ({ id, file: `/media/private/lead-photos/${id}.jpg` }))
    },
    async readFile(file) {
      const id = Number(file.match(/(\d+)\.jpg$/)?.[1])
      if (opts.missing?.includes(id)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      return new Uint8Array([0xff, 0xd8, id])
    },
  }
  const logs: string[] = []
  const deps: OutboxDeps = {
    async due(now) {
      return rows
        .filter((r) => r.status === 'pending' && new Date(r.nextAttemptAt) <= now)
        .map((r) => ({ ...r, id: r.id }))
    },
    async markSent(id, at) {
      Object.assign(rows[Number(id) - 1], { status: 'sent', sentAt: at })
    },
    async markRetry(id, v) {
      Object.assign(rows[Number(id) - 1], {
        attempts: v.attempts,
        nextAttemptAt: v.nextAttemptAt.toISOString(),
        lastError: v.lastError,
      })
    },
    async markFailed(id, v) {
      Object.assign(rows[Number(id) - 1], {
        status: 'failed',
        failedAt: v.failedAt,
        lastError: v.lastError,
      })
    },
    send: (text) => sendTelegramMessage(CFG, text, { fetchImpl }),
    leadPhotos: (row) => prepareLeadPhotos(row.refId, io, clock),
    sendPhotos: (caption, files) => sendTelegramPhotos(CFG, caption, files, { fetchImpl }),
    sleep: async () => {},
    now: () => clock,
    log: (_l, m) => void logs.push(m),
  }
  const submit = async (leadId: number) => {
    await enqueueTelegram(
      db,
      { kind: 'lead', refId: leadId, text: 'Заявка' },
      { env: ENV, now: clock },
    )
    await enqueueTelegram(
      db,
      { kind: LEAD_PHOTOS_KIND, refId: leadId, text: '<b>Фото до заявки №42</b>' },
      { env: ENV, now: clock },
    )
  }
  return {
    rows,
    calls,
    logs,
    db,
    submit,
    pass: () => runTelegramOutbox(deps),
    later: (ms: number) => void (clock = new Date(clock.getTime() + ms)),
    photoRow: () => rows.find((r) => r.kind === LEAD_PHOTOS_KIND)!,
  }
}

describe('lead photos in Telegram', () => {
  it('one photo → sendPhoto with the caption, right after the lead message', async () => {
    const w = world({ photos: 1 })
    await w.submit(42)
    expect(await w.pass()).toEqual({ sent: 2, retried: 0, failed: 0 })
    expect(w.calls.map((c) => c.method)).toEqual(['sendMessage', 'sendPhoto'])
    const f = w.calls[1].form
    expect(f.get('chat_id')).toBe('-100')
    expect(f.get('caption')).toBe('<b>Фото до заявки №42</b>')
    expect(f.get('parse_mode')).toBe('HTML')
    expect(f.get('photo')).toBeInstanceOf(Blob)
    expect(w.photoRow().status).toBe('sent')
  })

  it('three photos → one album, caption on the first, files as attach:// parts', async () => {
    const w = world({ photos: 3 })
    await w.submit(42)
    await w.pass()
    expect(w.calls.map((c) => c.method)).toEqual(['sendMessage', 'sendMediaGroup'])
    const f = w.calls[1].form
    expect(JSON.parse(String(f.get('media')))).toEqual([
      {
        type: 'photo',
        media: 'attach://photo0',
        caption: '<b>Фото до заявки №42</b>',
        parse_mode: 'HTML',
      },
      { type: 'photo', media: 'attach://photo1' },
      { type: 'photo', media: 'attach://photo2' },
    ])
    for (const k of ['photo0', 'photo1', 'photo2']) expect(f.get(k)).toBeInstanceOf(Blob)
    expect(f.get('photo3')).toBeNull()
  })

  it('a failed album is retried once later; after it went, no second album', async () => {
    const w = world({ photos: 3, replies: [200, 502] })
    await w.submit(42)
    expect(await w.pass()).toEqual({ sent: 1, retried: 1, failed: 0 })
    expect(w.photoRow()).toMatchObject({ status: 'pending', attempts: 1 })
    await w.pass() // not due yet
    w.later(60_000)
    expect(await w.pass()).toEqual({ sent: 1, retried: 0, failed: 0 })
    w.later(3600_000)
    await w.pass()
    // The same event cannot be queued twice either.
    expect(await w.submit(42)).toBeUndefined()
    await w.pass()
    expect(w.calls.filter((c) => c.method === 'sendMediaGroup')).toHaveLength(2) // 502 + the one that went
    expect(w.rows.filter((r) => r.kind === LEAD_PHOTOS_KIND)).toHaveLength(1)
  })

  it('the lead message did not go → the photos wait, no attempt spent', async () => {
    const w = world({ photos: 2, replies: [500] })
    await w.submit(42)
    expect(await w.pass()).toEqual({ sent: 0, retried: 1, failed: 0 })
    expect(w.calls.map((c) => c.method)).toEqual(['sendMessage'])
    const text = w.rows.find((r) => r.kind === 'lead')!
    expect(w.photoRow()).toMatchObject({
      status: 'pending',
      attempts: 0,
      nextAttemptAt: text.nextAttemptAt,
      lastError: 'waiting for the lead message',
    })
    w.later(60_000)
    await w.pass()
    expect(w.calls.map((c) => c.method)).toEqual(['sendMessage', 'sendMessage', 'sendMediaGroup'])
  })

  it('the lead message failed for good → the photos fail with the reason', async () => {
    const w = world({ photos: 1 })
    await w.submit(42)
    w.rows[0].status = 'failed'
    await w.pass()
    expect(w.calls).toEqual([])
    expect(w.photoRow()).toMatchObject({ status: 'failed', lastError: 'lead message not sent' })
  })

  it('a photo file missing on disk → «failed» with the reason, the message is untouched', async () => {
    const w = world({ photos: 2, missing: [8] })
    await w.submit(42)
    expect(await w.pass()).toEqual({ sent: 1, retried: 0, failed: 1 })
    expect(w.calls.map((c) => c.method)).toEqual(['sendMessage'])
    expect(w.photoRow()).toMatchObject({
      status: 'failed',
      lastError: 'photo 8: file not found on disk',
    })
    expect(w.rows[0].status).toBe('sent')
    expect(w.logs).toContain('lead-photos 42: not sent — photo 8: file not found on disk')
    expect(w.logs.join('\n')).not.toMatch(/T0KEN|lead-photos\/|\.jpg/)
  })

  it('token or chat empty → nothing is queued', async () => {
    const create = vi.fn()
    for (const env of [
      { TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '-100' },
      { TELEGRAM_BOT_TOKEN: 'T0KEN', TELEGRAM_CHAT_ID: '' },
    ] as unknown as NodeJS.ProcessEnv[])
      expect(
        await enqueueTelegram(
          { create },
          { kind: LEAD_PHOTOS_KIND, refId: 42, text: 'x' },
          { env },
        ),
      ).toBe('disabled')
    expect(create).not.toHaveBeenCalled()
  })
})
