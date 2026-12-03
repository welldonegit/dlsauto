/**
 * KeyCRM configuration from env (stage 6, KEYCRM_PLAN §3.4). One master switch:
 * anything but `KEYCRM_ENABLED=true` (or a missing API key) keeps the site fully
 * local — orders stay `pending`, the worker sends nothing, the checkout does not
 * ask KeyCRM and both webhooks answer 404. Server-side only.
 */
export const KEYCRM_DEFAULT_BASE_URL = 'https://openapi.keycrm.app/v1'

export type KeycrmConfig = {
  enabled: boolean
  baseUrl: string
  apiKey: string
  /** «Сайт» order source id (KeyCRM → Налаштування → Джерела). */
  sourceId: number | null
  /** Warehouse new products get their stock on (read in the KeyCRM UI). */
  warehouseId: number | null
  stockWebhookSecret: string
  orderWebhookSecret: string
}

const toId = (v: string | undefined): number | null => {
  const n = Number((v ?? '').trim())
  return Number.isInteger(n) && n > 0 ? n : null
}

export function keycrmConfig(env: NodeJS.ProcessEnv = process.env): KeycrmConfig {
  const apiKey = (env.KEYCRM_API_KEY ?? '').trim()
  return {
    enabled: env.KEYCRM_ENABLED === 'true' && apiKey !== '',
    baseUrl: (env.KEYCRM_API_URL ?? '').trim().replace(/\/+$/, '') || KEYCRM_DEFAULT_BASE_URL,
    apiKey,
    sourceId: toId(env.KEYCRM_SOURCE_ID),
    warehouseId: toId(env.KEYCRM_WAREHOUSE_ID),
    stockWebhookSecret: (env.KEYCRM_STOCK_WEBHOOK_SECRET ?? '').trim(),
    orderWebhookSecret: (env.KEYCRM_ORDER_WEBHOOK_SECRET ?? '').trim(),
  }
}

export function isKeycrmEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return keycrmConfig(env).enabled
}

/**
 * Payment method ids in the client's account (`GET /order/payment-method`,
 * recon 03.12) — Р81. Constants, not env: they are account data, not secrets.
 */
export const PAYMENT_METHOD = {
  creditCard: 2,
  cashOnDelivery: 6, // «Наложенный платеж»
  bankAccount: 7, // «Оплата на счет»
} as const

/** «НОВА ПОЧТА» — the only delivery service in the account (recon 03.12). */
export const DELIVERY_SERVICE_NOVA_POSHTA = 3
