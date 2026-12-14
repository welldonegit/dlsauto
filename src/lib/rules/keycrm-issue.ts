/**
 * Reasons of the «Не передано в KeyCRM» list (batch 26, ARCH §17, prompt
 * «Решения»): a published new product that did not open by itself. Only the site
 * sets and clears them. `data_error`, `mismatch` and `manual_stock_check` are not
 * processed automatically — only after «Повторити» (26.5); `no_stock` and
 * `stale_day` clear themselves when the cause is gone.
 */
export const KEYCRM_ISSUES = [
  'data_error',
  'mismatch',
  'manual_stock_check',
  'no_stock',
  'stale_day',
] as const

export type KeycrmIssue = (typeof KEYCRM_ISSUES)[number]

export const KEYCRM_ISSUE_LABEL: Record<KeycrmIssue, string> = {
  data_error: 'Помилка даних (KeyCRM відхилив картку)',
  mismatch: 'Розбіжність при звірці',
  manual_stock_check: 'Залишок на ручній перевірці',
  no_stock: 'Немає залишку в KeyCRM',
  stale_day: 'Не вдалося за добу',
}

export const KEYCRM_ISSUE_OPTIONS = KEYCRM_ISSUES.map((value) => ({
  value,
  label: KEYCRM_ISSUE_LABEL[value],
}))

/** Reasons a positive available stock clears when it opens the product (В15). */
export const ISSUES_CLEARED_BY_STOCK: readonly KeycrmIssue[] = ['no_stock', 'manual_stock_check']

/** Reasons that stop the automatic processing until «Повторити». */
export const BLOCKING_ISSUES: readonly KeycrmIssue[] = [
  'data_error',
  'mismatch',
  'manual_stock_check',
]
