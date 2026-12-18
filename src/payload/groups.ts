/**
 * Admin menu groups (STAGE_ADMIN_SIMPLE, owner 18.12), by how often staff open
 * them. The menu lists groups in the order their first collection appears in
 * `payload.config.ts` (collections, then globals), so that array keeps the
 * daily ones first.
 */
export const GROUP = {
  /** Every day: orders, leads, products, reviews. */
  daily: 'Щоденне',
  /** Site texts, pictures and settings. */
  content: 'Контент',
  /** Rarely edited reference lists. */
  refs: 'Довідники',
  /** Logs and service tables. */
  service: 'Службове',
} as const
