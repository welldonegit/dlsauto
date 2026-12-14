/**
 * Atomic stock reservation (prompt §В, Р28). Decrements `quantity` and bumps
 * `in_reserve` for each line in ONE transaction, only `WHERE quantity >= qty`, so
 * two buyers can never both take the last part — the loser's conditional UPDATE
 * matches 0 rows and the whole transaction rolls back. Pure over an injected
 * node-postgres-like client so it is unit-testable without a live DB; the real
 * atomicity is the single transaction + row lock in Postgres.
 */

export type ReserveClient = {
  query: (sql: string, params?: unknown[]) => Promise<{ rowCount: number | null }>
}

const RESTORE_SQL = `UPDATE products
   SET quantity = quantity + $2,
       in_reserve = GREATEST(COALESCE(in_reserve, 0) - $2, 0)
   WHERE id = $1`

/**
 * Release a previous reservation (order cancellation, owner 30.11). Reverses
 * {@link reserveLines}: adds the quantity back and drops the hold (clamped at 0),
 * so a cancelled order's parts become buyable again. One transaction, by product
 * id. Pure over the same injected client for unit-testing.
 */
export async function restoreLines(
  client: ReserveClient,
  lines: { productId: number; qty: number }[],
): Promise<void> {
  await client.query('BEGIN')
  try {
    for (const line of lines) {
      if (line.productId) await client.query(RESTORE_SQL, [line.productId, line.qty])
    }
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  }
}

const RESERVE_SQL = `UPDATE products
   SET quantity = quantity - $2,
       in_reserve = COALESCE(in_reserve, 0) + $2
   WHERE sku = $1 AND status = 'in_stock' AND quantity >= $2
     AND lifecycle IN ('legacy', 'open')
   RETURNING id`

/**
 * Reserve all lines atomically. Returns the SKUs that could not be reserved
 * (already gone); an empty array means full success (committed). On any failure
 * nothing is reserved (rolled back).
 */
export async function reserveLines(
  client: ReserveClient,
  lines: { sku: string; qty: number }[],
): Promise<string[]> {
  const sold: string[] = []
  await client.query('BEGIN')
  try {
    for (const line of lines) {
      const res = await client.query(RESERVE_SQL, [line.sku, line.qty])
      if ((res.rowCount ?? 0) === 0) sold.push(line.sku)
    }
    if (sold.length) {
      await client.query('ROLLBACK')
      return sold
    }
    await client.query('COMMIT')
    return []
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  }
}
