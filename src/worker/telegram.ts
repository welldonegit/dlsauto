/**
 * Telegram outbox sender and clean-up (STAGE_TELEGRAM_NOTIFY_25, DEV_CONTEXT §6).
 *
 * Send (every 15 s): due `pending` rows oldest first, one at a time, ≥ 3 s apart
 * (Telegram allows ~20 messages a minute in a group). A row is marked `sent`
 * right after Telegram confirms — one event, one message. A failure moves the
 * next attempt by 1, 2, 5, 15, 30, 60 min, then hourly; 429 waits at least
 * `retry_after` and ends the pass. A row older than 24 h is `failed` without
 * another attempt (stays in the admin).
 *
 * Clean-up (daily): `sent` rows 30 days after sending, `failed` rows 30 days
 * after they failed. `pending` rows are never removed here.
 *
 * Lead photos (owner 14.12): a `lead-photos` row goes out only after its lead's
 * `lead` row is `sent` — until then it waits without spending an attempt; the
 * message failed / never queued, the lead gone or a file missing → `failed`
 * with the reason (the message is not touched). One photo → sendPhoto, 2–3 → one
 * album (sendMediaGroup); same retries, 24 h limit and clean-up as messages.
 *
 * Logs: event kind and id only.
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import type { Where } from 'payload'

import { log } from '@/integrations/http'
import {
  type TelegramPhotoFile,
  type TelegramSendResult,
  logTelegramDisabledOnce,
  sendTelegramMessage,
  sendTelegramPhotos,
  telegramConfig,
} from '@/integrations/telegram'
import { getPayloadClient } from '@/lib/payload'
import { outboxKey } from '@/lib/telegram/outbox'

export const SEND_PAUSE_MS = 3_000
export const BATCH_LIMIT = 10
export const MAX_AGE_MS = 24 * 60 * 60_000
export const KEEP_MS = 30 * 24 * 60 * 60_000
const BACKOFF_MIN = [1, 2, 5, 15, 30, 60]

/** Pause before attempt `attempts + 1`, after `attempts` failures (≥ 1). */
export function retryDelayMs(attempts: number): number {
  const i = Math.min(Math.max(attempts, 1), BACKOFF_MIN.length) - 1
  return BACKOFF_MIN[i] * 60_000
}

export type OutboxRow = {
  id: number | string
  kind: string
  refId: string
  text: string
  attempts: number
  createdAt: string
}

export type OutboxDeps = {
  due(now: Date, limit: number): Promise<OutboxRow[]>
  markSent(id: OutboxRow['id'], at: Date): Promise<void>
  markRetry(
    id: OutboxRow['id'],
    v: { attempts: number; nextAttemptAt: Date; lastError: string },
  ): Promise<void>
  markFailed(
    id: OutboxRow['id'],
    v: { attempts: number; failedAt: Date; lastError: string },
  ): Promise<void>
  /** Undefined = sending is off. */
  send?: (text: string) => Promise<TelegramSendResult>
  /** `lead-photos` rows: what to send, or why not (yet). */
  leadPhotos?: (row: OutboxRow) => Promise<LeadPhotosPrep>
  sendPhotos?: (caption: string, files: TelegramPhotoFile[]) => Promise<TelegramSendResult>
  sleep(ms: number): Promise<void>
  now(): Date
  log(level: 'info' | 'warn' | 'error', msg: string): void
}

export type OutboxPass = { sent: number; retried: number; failed: number }

export const LEAD_PHOTOS_KIND = 'lead-photos'

export type LeadPhotosPrep =
  | { state: 'ready'; files: TelegramPhotoFile[] }
  /** The lead's message is not sent yet: try again at `until`, no attempt spent. */
  | { state: 'wait'; until: Date }
  /** Will never go: the reason, without personal data. */
  | { state: 'fail'; error: string }

export async function runTelegramOutbox(deps: OutboxDeps): Promise<OutboxPass> {
  const out: OutboxPass = { sent: 0, retried: 0, failed: 0 }
  if (!deps.send) return out
  const rows = await deps.due(deps.now(), BATCH_LIMIT)
  let first = true
  for (const row of rows) {
    const tag = `${row.kind} ${row.refId}`
    const now = deps.now()
    if (now.getTime() - new Date(row.createdAt).getTime() > MAX_AGE_MS) {
      await deps.markFailed(row.id, {
        attempts: row.attempts,
        failedAt: now,
        lastError: 'expired: not sent within 24 h',
      })
      deps.log('warn', `${tag}: not sent within 24 h — failed`)
      out.failed += 1
      continue
    }

    let send: () => Promise<TelegramSendResult>
    if (row.kind === LEAD_PHOTOS_KIND) {
      const prep: LeadPhotosPrep =
        deps.leadPhotos && deps.sendPhotos
          ? await deps.leadPhotos(row)
          : { state: 'fail', error: 'photo sending not wired' }
      if (prep.state === 'wait') {
        await deps.markRetry(row.id, {
          attempts: row.attempts,
          nextAttemptAt: prep.until.getTime() > now.getTime() ? prep.until : now,
          lastError: 'waiting for the lead message',
        })
        continue
      }
      if (prep.state === 'fail') {
        await deps.markFailed(row.id, {
          attempts: row.attempts,
          failedAt: now,
          lastError: prep.error,
        })
        deps.log('warn', `${tag}: not sent — ${prep.error}`)
        out.failed += 1
        continue
      }
      const sendPhotos = deps.sendPhotos!
      send = () => sendPhotos(row.text, prep.files)
    } else {
      const sendText = deps.send
      send = () => sendText(row.text)
    }

    if (!first) await deps.sleep(SEND_PAUSE_MS)
    first = false

    const r = await send()
    const at = deps.now()
    if (r.ok) {
      await deps.markSent(row.id, at)
      deps.log('info', `${tag}: sent`)
      out.sent += 1
      continue
    }
    const attempts = row.attempts + 1
    const waitMs = Math.max(retryDelayMs(attempts), (r.retryAfterSec ?? 0) * 1000)
    await deps.markRetry(row.id, {
      attempts,
      nextAttemptAt: new Date(at.getTime() + waitMs),
      lastError: r.error,
    })
    deps.log('warn', `${tag}: attempt ${attempts} failed (${r.status ?? 'network'})`)
    out.retried += 1
    // Rate limit is per chat — the rest of the batch would hit it too.
    if (r.status === 429) break
  }
  return out
}

export type LeadPhotosIo = {
  /** Status of the lead's own message row (`lead:<id>`); null = not queued. */
  message(leadId: string): Promise<{ status: string; nextAttemptAt?: string | null } | null>
  /** The lead's photos in its order: record id and file path; null = no lead. */
  photos(leadId: string): Promise<{ id: number | string; file: string | null }[] | null>
  readFile(file: string): Promise<Uint8Array<ArrayBuffer>>
}

/** Decide what a `lead-photos` row does now (see the header). */
export async function prepareLeadPhotos(
  leadId: string,
  io: LeadPhotosIo,
  now: Date,
): Promise<LeadPhotosPrep> {
  const msg = await io.message(leadId)
  if (!msg) return { state: 'fail', error: 'lead message not queued' }
  if (msg.status === 'failed') return { state: 'fail', error: 'lead message not sent' }
  if (msg.status !== 'sent') {
    const at = msg.nextAttemptAt ? new Date(msg.nextAttemptAt) : now
    return { state: 'wait', until: Number.isFinite(at.getTime()) ? at : now }
  }
  const photos = await io.photos(leadId)
  if (!photos) return { state: 'fail', error: 'lead not found' }
  if (!photos.length) return { state: 'fail', error: 'lead has no photos' }
  const files: TelegramPhotoFile[] = []
  for (const [i, p] of photos.entries()) {
    if (!p.file) return { state: 'fail', error: `photo ${p.id}: record not found` }
    try {
      files.push({ data: await io.readFile(p.file), filename: `photo-${i + 1}.jpg` })
    } catch {
      return { state: 'fail', error: `photo ${p.id}: file not found on disk` }
    }
  }
  return { state: 'ready', files }
}

/** Where-clauses of the daily clean-up (exported for the test). */
export function cleanupWhere(now: Date): { sent: Where; failed: Where } {
  const cutoff = new Date(now.getTime() - KEEP_MS).toISOString()
  return {
    sent: { and: [{ status: { equals: 'sent' } }, { sentAt: { less_than: cutoff } }] },
    failed: { and: [{ status: { equals: 'failed' } }, { failedAt: { less_than: cutoff } }] },
  }
}

export type CleanupDeps = {
  /** Deletes the rows matching `where`, returns how many. */
  deleteWhere(where: Where): Promise<number>
  now(): Date
  log(level: 'info' | 'warn' | 'error', msg: string): void
}

export async function runTelegramCleanup(deps: CleanupDeps): Promise<number> {
  const w = cleanupWhere(deps.now())
  const n = (await deps.deleteWhere(w.sent)) + (await deps.deleteWhere(w.failed))
  if (n) deps.log('info', `outbox clean-up: ${n} rows removed`)
  return n
}

// ------------------------------------------------------------ Payload wiring

const workerLog = (level: 'info' | 'warn' | 'error', msg: string) => log('telegram', level, msg)

export async function runTelegramOutboxTick(): Promise<OutboxPass> {
  const cfg = telegramConfig()
  if (!cfg) {
    logTelegramDisabledOnce()
    return { sent: 0, retried: 0, failed: 0 }
  }
  const payload = await getPayloadClient()
  return runTelegramOutbox({
    async due(now, limit) {
      const r = await payload.find({
        collection: 'telegram-messages',
        where: {
          and: [
            { status: { equals: 'pending' } },
            { nextAttemptAt: { less_than_equal: now.toISOString() } },
          ],
        },
        sort: 'createdAt',
        limit,
        depth: 0,
        pagination: false,
      })
      return r.docs.map((d) => ({
        id: d.id,
        kind: d.kind,
        refId: d.refId,
        text: d.text,
        attempts: d.attempts ?? 0,
        createdAt: d.createdAt,
      }))
    },
    async markSent(id, at) {
      await payload.update({
        collection: 'telegram-messages',
        id,
        data: { status: 'sent', sentAt: at.toISOString(), lastError: null },
        depth: 0,
      })
    },
    async markRetry(id, v) {
      await payload.update({
        collection: 'telegram-messages',
        id,
        data: {
          attempts: v.attempts,
          nextAttemptAt: v.nextAttemptAt.toISOString(),
          lastError: v.lastError,
        },
        depth: 0,
      })
    },
    async markFailed(id, v) {
      await payload.update({
        collection: 'telegram-messages',
        id,
        data: {
          status: 'failed',
          attempts: v.attempts,
          failedAt: v.failedAt.toISOString(),
          lastError: v.lastError,
        },
        depth: 0,
      })
    },
    send: (text) => sendTelegramMessage(cfg, text),
    leadPhotos: (row) =>
      prepareLeadPhotos(
        row.refId,
        {
          async message(leadId) {
            const r = await payload.find({
              collection: 'telegram-messages',
              where: { key: { equals: outboxKey('lead', leadId) } },
              limit: 1,
              depth: 0,
              pagination: false,
            })
            const d = r.docs[0]
            return d ? { status: d.status, nextAttemptAt: d.nextAttemptAt } : null
          },
          async photos(leadId) {
            const lead = await payload
              .findByID({ collection: 'leads', id: leadId, depth: 0, overrideAccess: true })
              .catch(() => null)
            if (!lead) return null
            const ids = (lead.photo ?? []).map((p) => (typeof p === 'object' ? p.id : p))
            if (!ids.length) return []
            const r = await payload.find({
              collection: 'lead-photos',
              where: { id: { in: ids } },
              limit: ids.length,
              depth: 0,
              pagination: false,
              overrideAccess: true,
            })
            const dir = payload.collections['lead-photos'].config.upload.staticDir ?? ''
            const byId = new Map(r.docs.map((d) => [d.id, d.filename]))
            return ids.map((id) => {
              const name = byId.get(id)
              return { id, file: name ? path.join(dir, name) : null }
            })
          },
          readFile: (file) => readFile(file),
        },
        new Date(),
      ),
    sendPhotos: (caption, files) => sendTelegramPhotos(cfg, caption, files),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => new Date(),
    log: workerLog,
  })
}

export async function runTelegramCleanupTick(): Promise<number> {
  const payload = await getPayloadClient()
  return runTelegramCleanup({
    async deleteWhere(where) {
      const r = await payload.delete({ collection: 'telegram-messages', where, depth: 0 })
      return r.docs.length
    },
    now: () => new Date(),
    log: workerLog,
  })
}
