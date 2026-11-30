/**
 * Import review reasons (STAGE_IMPORT, Р57–Р60). A product imported from Prom
 * with doubtful data is created `hidden` with `needsReview = true` and one or
 * more of these reason codes, so a human can check and publish it. Shared by the
 * Products collection (select options, card) and the import script.
 */
export const REVIEW_REASONS = [
  { value: 'markup', label: 'Розмітка: на перевірку (тип / сторона)' },
  { value: 'no_photo', label: 'Немає фото' },
  { value: 'price_from', label: 'Ціна «від»' },
  { value: 'currency', label: 'Валюта не UAH' },
  { value: 'on_order', label: 'Під замовлення (кількість-статус)' },
  { value: 'model', label: 'Модель / покоління не визначено' },
  { value: 'model_unknown_gen', label: 'Покоління немає в довіднику' },
  { value: 'oem_shared', label: 'Спірний код (на деталях ≥ 2 типів)' },
] as const

export type ReviewReason = (typeof REVIEW_REASONS)[number]['value']

/** Payload select options for the reviewReasons field. */
export const REVIEW_REASON_OPTIONS = REVIEW_REASONS.map((r) => ({
  label: r.label,
  value: r.value,
}))

/** uk label for a reason code. */
export function reviewReasonLabel(value: ReviewReason): string {
  return REVIEW_REASONS.find((r) => r.value === value)?.label ?? value
}
