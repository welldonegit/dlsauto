/**
 * Bulky parts → prepayment rule (DEV_CONTEXT §5, PROJECT_CONTEXT §1, client
 * 01.12). A part type can be marked «габаритна» (`partTypes.bulky`); a product
 * can override it per item (`products.bulkyOverride`). When the cart holds at
 * least one bulky part, cash-on-delivery is not offered — only full online
 * payment or a prepayment (from `settings.payment.prepayment.amount`, 3000 ₴).
 * A cart of small parts only (до 5 кг) keeps cash-on-delivery.
 *
 * Pure + framework-free so the cart API, checkout UI and tests share it.
 */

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

export type PaymentConfig = { card: boolean; cod: boolean; prepayment: boolean }

/**
 * Which payment methods to offer given the cart composition. With a bulky part
 * present, cash-on-delivery is dropped (prepayment / full card stay as
 * configured); otherwise the configured set is returned unchanged.
 */
export function paymentMethods(cfg: PaymentConfig, hasBulky: boolean): PaymentConfig {
  if (!hasBulky) return cfg
  return { card: cfg.card, cod: false, prepayment: cfg.prepayment }
}
