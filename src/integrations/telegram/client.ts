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

  return resultOf(res)
}

/** Telegram's answer → our result (status, retry_after, short description). */
async function resultOf(res: Response): Promise<TelegramSendResult> {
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

export type TelegramPhotoFile = { data: Uint8Array<ArrayBuffer>; filename: string }

/**
 * The lead's photos (owner 14.12), uploaded as files (multipart/form-data):
 * one → `sendPhoto`, two or more → one album with `sendMediaGroup` (2–10 items,
 * each `media` = `attach://<part name>`). The caption (Telegram HTML, ≤ 1024
 * characters) goes on the photo, or on the album's first item.
 * https://core.telegram.org/bots/api#sendphoto ·
 * https://core.telegram.org/bots/api#sendmediagroup ·
 * https://core.telegram.org/bots/api#sending-files
 */
export async function sendTelegramPhotos(
  cfg: TelegramConfig,
  caption: string,
  files: TelegramPhotoFile[],
  opts: { fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<TelegramSendResult> {
  const { fetchImpl = fetch, timeoutMs = 60_000 } = opts
  if (!files.length) return { ok: false, error: 'no photos' }
  const form = new FormData()
  form.set('chat_id', cfg.chatId)
  const blob = (f: TelegramPhotoFile) => new Blob([f.data], { type: 'image/jpeg' })
  let method: 'sendPhoto' | 'sendMediaGroup'
  if (files.length === 1) {
    method = 'sendPhoto'
    form.set('photo', blob(files[0]), files[0].filename)
    form.set('caption', caption)
    form.set('parse_mode', 'HTML')
  } else {
    method = 'sendMediaGroup'
    const media = files.map((f, i) => ({
      type: 'photo',
      media: `attach://photo${i}`,
      ...(i === 0 ? { caption, parse_mode: 'HTML' } : {}),
    }))
    form.set('media', JSON.stringify(media))
    files.forEach((f, i) => form.set(`photo${i}`, blob(f), f.filename))
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetchImpl(`${API}/bot${cfg.token}/${method}`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    })
  } catch {
    return { ok: false, error: controller.signal.aborted ? 'timeout' : 'network error' }
  } finally {
    clearTimeout(timer)
  }
  return resultOf(res)
}
