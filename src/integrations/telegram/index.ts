// telegram integration — see ./README.md.
// All Bot API access goes through this module.
export { isTelegramEnabled, logTelegramDisabledOnce, telegramConfig } from './config'
export type { TelegramConfig } from './config'
export { sendTelegramMessage, sendTelegramPhotos } from './client'
export type { TelegramPhotoFile, TelegramSendResult } from './client'
export { TELEGRAM_MAX, esc, fitTelegram, link } from './html'
export { leadMessage, leadPhotosCaption, orderMessage, reviewMessage } from './messages'
export type {
  LeadTelegramData,
  OrderTelegramData,
  ReviewTelegramData,
  TelegramProduct,
} from './messages'
