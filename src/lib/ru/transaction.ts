import type { PayloadRequest } from 'payload'

/**
 * The one check of every ru write in a Payload transaction (`apply:ru-products`,
 * «ru-auto», `apply:ru-content`, `apply:fix-condition-1220`). On an error inside
 * an operation Payload rolls the transaction back itself and drops its id from
 * `req` — a later call with that `req` would run outside it (auto-commit), and
 * the caller's rollback could not undo it. Call it after each write, before
 * anything else runs with the same `req`; it throws, the caller rolls back.
 */
export function assertTransactionOpen(
  req: Pick<Partial<PayloadRequest>, 'transactionID'>,
  transactionID: string | number,
): void {
  if (req.transactionID !== transactionID) {
    throw new Error('the transaction was closed by Payload')
  }
}
