/**
 * monoPay safety-check schedule (STAGE_MONOPAY §4, owner decision). The worker
 * scans OUR DB every 5 min; it calls monobank for an invoice's status ONLY as a
 * fallback — when no webhook arrived for longer than 10 min — and at most THREE
 * times per invoice, with a growing pause: ~10 min, ~30 min, and shortly before
 * the invoice expires. Pure time math so the attempt schedule is unit-tested.
 */
const MIN = 60_000

/** 1st check at +10 min, 2nd at +30 min, 3rd ~5 min before expiry. */
export const FIRST_CHECK_MS = 10 * MIN
export const SECOND_CHECK_MS = 30 * MIN
export const PRE_EXPIRY_MS = 5 * MIN
export const MAX_CHECKS = 3

/** When the `checks`-th safety check becomes due (ms epoch), or null if none left. */
export function safetyCheckDueAt(
  createdAt: number,
  validUntil: number,
  checks: number,
): number | null {
  if (checks === 0) return createdAt + FIRST_CHECK_MS
  if (checks === 1) return createdAt + SECOND_CHECK_MS
  if (checks === 2) return validUntil - PRE_EXPIRY_MS
  return null
}

export function isInvoiceExpired(now: number, validUntil: number): boolean {
  return Number.isFinite(validUntil) && validUntil <= now
}

/**
 * Should the worker call monobank for this invoice now? Only when a check is due,
 * the cap is not reached, and the invoice has not expired (expiry is handled
 * without any bank call).
 */
export function isSafetyCheckDue(input: {
  now: number
  createdAt: number
  validUntil: number
  checks: number
}): boolean {
  const { now, createdAt, validUntil, checks } = input
  if (checks >= MAX_CHECKS) return false
  if (isInvoiceExpired(now, validUntil)) return false
  const due = safetyCheckDueAt(createdAt, validUntil, checks)
  return due != null && now >= due
}
