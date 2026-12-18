/**
 * Telegram outbox (DEV_CONTEXT §4 `telegram-messages`, §6). The site never
 * calls Telegram while answering a customer: after an order, lead or review is
 * written it only inserts one row here; the worker sends it (src/worker/telegram.ts).
 * `key` is unique per event (`order:<id>`, …) — the same event is never queued
 * twice. Logs carry only the event kind and id.
 */
import { log } from '@/integrations/http'
import { isTelegramEnabled, logTelegramDisabledOnce } from '@/integrations/telegram'

/**
 * `lead-photos` — the photos of a lead, sent after its `lead` message (owner 14.12);
 * `prices` — price alerts (Р92: KeyCRM unreadable, a round to confirm, a price
 * that did not reach Prom), refId `<what>-<time>`.
 */
export type TelegramKind = 'order' | 'lead' | 'review' | 'lead-photos' | 'prices'

export type OutboxNewRow = {
  key: string
  kind: TelegramKind
  refId: string
  text: string
  status: 'pending'
  attempts: number
  nextAttemptAt: string
}

/** The one write the outbox needs (Payload's `create` fits). */
export type OutboxWriter = {
  create(args: { collection: 'telegram-messages'; data: OutboxNewRow }): Promise<unknown>
}

export const outboxKey = (kind: TelegramKind, refId: string | number): string => `${kind}:${refId}`

/**
 * Queue one message. Never throws: a failed insert is one log line and the
 * order / lead / review stands. Off (no token / chat) → nothing is queued, so
 * enabling the bot later does not flood the chat with old events.
 */
export async function enqueueTelegram(
  db: OutboxWriter,
  ev: { kind: TelegramKind; refId: string | number; text: string },
  opts: { now?: Date; env?: NodeJS.ProcessEnv } = {},
): Promise<'queued' | 'disabled' | 'failed'> {
  if (!isTelegramEnabled(opts.env)) {
    logTelegramDisabledOnce()
    return 'disabled'
  }
  const now = opts.now ?? new Date()
  try {
    await db.create({
      collection: 'telegram-messages',
      data: {
        key: outboxKey(ev.kind, ev.refId),
        kind: ev.kind,
        refId: String(ev.refId),
        text: ev.text,
        status: 'pending',
        attempts: 0,
        nextAttemptAt: now.toISOString(),
      },
    })
    return 'queued'
  } catch {
    log('telegram', 'error', `${ev.kind} ${ev.refId}: queueing failed`)
    return 'failed'
  }
}
