/**
 * GTM container ID from settings (polish 2, DEV_CONTEXT §2). One field — GA4
 * and the Meta pixel are configured only inside the container (no separate IDs:
 * double counting). Empty or malformed → null → nothing is loaded.
 */
const GTM_ID = /^GTM-[A-Z0-9]{4,12}$/

/** Trimmed, upper-cased ID, or null when empty / not a GTM container ID. */
export function normalizeGtmId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const v = value.trim().toUpperCase()
  return GTM_ID.test(v) ? v : null
}

/** Payload validator: empty is fine (no GTM), otherwise the GTM-XXXXXXX form. */
export function validateGtmId(value: unknown): true | string {
  if (value == null || (typeof value === 'string' && value.trim() === '')) return true
  return normalizeGtmId(value) ? true : 'Формат: GTM-XXXXXXX (латинські літери та цифри).'
}
