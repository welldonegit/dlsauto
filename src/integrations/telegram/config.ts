import { log } from '@/integrations/http'

/** Bot token + chat id (DEV_CONTEXT §6, STAGE_TELEGRAM_NOTIFY_25). */
export type TelegramConfig = { token: string; chatId: string }

/** Both set → the config; either empty → null (sending is off). */
export function telegramConfig(env: NodeJS.ProcessEnv = process.env): TelegramConfig | null {
  const token = (env.TELEGRAM_BOT_TOKEN ?? '').trim()
  const chatId = (env.TELEGRAM_CHAT_ID ?? '').trim()
  return token && chatId ? { token, chatId } : null
}

export function isTelegramEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return telegramConfig(env) !== null
}

let disabledLogged = false

/** One «telegram disabled» line per process — no personal data. */
export function logTelegramDisabledOnce(): void {
  if (disabledLogged) return
  disabledLogged = true
  log('telegram', 'info', 'telegram disabled (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID empty)')
}
