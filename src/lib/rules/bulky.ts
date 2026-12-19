/**
 * Bulky parts → prepayment rule (DEV_CONTEXT §5, PROJECT_CONTEXT §1, client
 * 01.12). A part type can be marked «габаритна» (`partTypes.bulky`); a product
 * can override it per item (`products.bulkyOverride`). When the cart holds at
 * least one bulky part, cash-on-delivery is not offered — only full online
 * payment or a prepayment (`settings.payment.prepayment`, see `prepaymentOffer`).
 * A cart of small parts only (до 5 кг) keeps cash-on-delivery.
 *
 * Pure + framework-free so the cart API, checkout UI and tests share it.
 */

export type PrepaymentSettings =
  { enabled?: boolean | null; amount?: number | null } | null | undefined

/**
 * The prepayment on offer (owner 19.12): its amount while «Пропонувати часткову
 * передплату» is on and the amount is set (> 0), else null — then no prepayment
 * line anywhere (product page, checkout) and no prepayment method. No fallback
 * amount. The admin requires the amount while the switch is on (Settings).
 */
export function prepaymentOffer(cfg: PrepaymentSettings): number | null {
  if (!cfg?.enabled) return null
  const n = Number(cfg.amount)
  return Number.isFinite(n) && n > 0 ? n : null
}

export type BulkyOverride = 'auto' | 'bulky' | 'small' | null | undefined

/** Resolve a single part's bulkiness: the product override wins over the type. */
export function isBulky(
  override: BulkyOverride,
  partTypeBulky: boolean | null | undefined,
): boolean {
  if (override === 'bulky') return true
  if (override === 'small') return false
  return Boolean(partTypeBulky)
}

export type PaymentConfig = { card: boolean; cod: boolean; account: boolean; prepayment: boolean }

/**
 * Which payment methods to offer given the cart composition (DEV_CONTEXT §5,
 * client 02.12). Bank transfer «на рахунок» (`account`) is always offered; a
 * small-only cart (до 5 кг) also gets cash-on-delivery, never prepayment; a cart
 * with a bulky part drops cash-on-delivery and offers prepayment (as configured).
 * Online card (`card`) is offered only while monoPay is configured — otherwise
 * «на рахунок» is the cashless method and the manager sends the requisites.
 */
export function paymentMethods(
  cfg: PaymentConfig,
  hasBulky: boolean,
  monopayConfigured = false,
): PaymentConfig {
  const card = cfg.card && monopayConfigured
  if (!hasBulky) return { card, cod: cfg.cod, account: cfg.account, prepayment: false }
  return { card, cod: false, account: cfg.account, prepayment: cfg.prepayment }
}
