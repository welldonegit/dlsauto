import './load-env'

import { sendTelegramMessage, telegramConfig } from '../src/integrations/telegram'

/**
 * `pnpm telegram:test` — one test message to the managers' chat
 * (STAGE_TELEGRAM_NOTIFY_25, DEPLOY «Telegram»). Run in the worker container
 * after TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set and the set deployed:
 *
 *   docker exec -it <worker> pnpm telegram:test
 *
 * Sends directly (not through the outbox), once. Exit 0 — delivered; 1 — not.
 */

const HINT: Record<number, string> = {
  400: 'перевірте TELEGRAM_CHAT_ID (id групи починається з -100…) і що бот доданий у групу',
  401: 'токен бота неправильний — скопіюйте TELEGRAM_BOT_TOKEN у @BotFather ще раз',
  403: 'бота видалили з групи або заблокували — додайте його в групу знову',
  429: 'забагато запитів — спробуйте за хвилину',
}

async function main(): Promise<void> {
  const cfg = telegramConfig()
  if (!cfg) {
    console.error(
      'Telegram не налаштовано: задайте TELEGRAM_BOT_TOKEN і TELEGRAM_CHAT_ID у змінних середовища (Dokploy → Environment), зробіть Deploy і запустіть знову.',
    )
    process.exit(1)
  }
  const r = await sendTelegramMessage(cfg, 'Тест DLSAuto: Telegram підключено')
  if (r.ok) {
    console.log('Надіслано: перевірте чат — там має бути «Тест DLSAuto: Telegram підключено».')
    process.exit(0)
  }
  const hint = r.status
    ? HINT[r.status]
    : 'немає зʼєднання з api.telegram.org — перевірте мережу сервера'
  console.error(`Не надіслано: ${r.error}${hint ? `\n${hint}` : ''}`)
  process.exit(1)
}

void main()
