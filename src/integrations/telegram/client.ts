/**
 * Bot API `sendMessage` with a plain fetch (no dependency). One attempt per
 * call — retries and pacing belong to the worker's outbox (src/worker/telegram.ts).
 * The token is part of the URL: the URL is never logged and errors carry only
 * the HTTP status and Telegram's own description.
 */
import type { FetchLike } from '@/integrations/http'

import type { TelegramConfig } from './config'

export type TelegramSendResult =
  | { ok: true }
  | {
      ok: false
      /** HTTP status; undefined = network error / timeout. */
      status?: number
      /** 429 → seconds Telegram asks to wait. */
      retryAfterSec?: number
      /** Short reason without personal data. */
      error: string
    }

const API = 'https://api.telegram.org'

export async function sendTelegramMessage(
  cfg: TelegramConfig,
  html: string,
  opts: { fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<TelegramSendResult> {
  const { fetchImpl = fetch, timeoutMs = 10_000 } = opts
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetchImpl(`${API}/bot${cfg.token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cfg.chatId,
        text: html,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      }),
      signal: controller.signal,
    })
  } catch {
    return { ok: false, error: controller.signal.aborted ? 'timeout' : 'network error' }
  } finally {
    clearTimeout(timer)
  }

  const body = (await res.json().catch(() => null)) as {
    ok?: boolean
    description?: string
    parameters?: { retry_after?: number }
  } | null
  if (res.ok && body?.ok) return { ok: true }
  const retryAfter = Number(body?.parameters?.retry_after)
  return {
    ok: false,
    status: res.status,
    ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfterSec: retryAfter } : {}),
    error: `${res.status} ${String(body?.description ?? res.statusText ?? '')}`
      .trim()
      .slice(0, 200),
  }
}
