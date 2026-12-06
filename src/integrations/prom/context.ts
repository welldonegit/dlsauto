import { SKIP_RECEIVED_AT } from '@/lib/rules/isNew'

/**
 * Request context the Prom import passes to `payload.create` for products.
 * Migrated parts keep `receivedAt` empty (Р61) — they are not new arrivals, so
 * the create hook (`receivedAtOnCreate`) must not stamp «today» on them.
 */
export const PROM_IMPORT_CONTEXT: Record<string, unknown> = { [SKIP_RECEIVED_AT]: true }
