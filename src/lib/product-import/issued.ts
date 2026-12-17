import type { Payload } from 'payload'
import type { Pool } from 'pg'

// Own pool accessor, not `./service`: the Products hook imports this file, and
// the migrate service loads the config — it must not pull the upload dir (IMPORT_DIR).
const pool = (payload: Payload): Pool => (payload.db as unknown as { pool: Pool }).pool

const PREFIX_RE = /^[A-Z0-9]{2,5}$/

/**
 * Articles ever given to rows of «Імпорт товарів» with this prefix (batch 26,
 * owner 14.12): kept on the row (`import_rows.data.issuedSku`) when the draft is
 * made, and never cleared — not by deleting the draft. Read by the article hook
 * so such a number is never given again (`nextSkuSeq`).
 */
export async function issuedImportSkus(payload: Payload, prefix: string): Promise<string[]> {
  if (!PREFIX_RE.test(prefix)) return []
  const r = await pool(payload).query<{ sku: string }>(
    `SELECT data->>'issuedSku' AS sku FROM import_rows WHERE data->>'issuedSku' LIKE $1`,
    [`${prefix}-%`],
  )
  return r.rows.map((x) => x.sku)
}

/**
 * Articles of this prefix products had before (`previousSkus`, owner 17.12):
 * an old article still leads to its product (308), so it is never given again.
 * hasMany text fields live in one shared table `products_texts` (path/text).
 */
export async function previousProductSkus(payload: Payload, prefix: string): Promise<string[]> {
  if (!PREFIX_RE.test(prefix)) return []
  const r = await pool(payload).query<{ sku: string }>(
    `SELECT text AS sku FROM products_texts WHERE path = 'previousSkus' AND text LIKE $1`,
    [`${prefix}-%`],
  )
  return r.rows.map((x) => x.sku)
}

/** Everything that makes a number of `prefix` taken, besides current articles. */
export async function usedSkusBesidesCurrent(
  payload: Payload,
  prefix: string,
): Promise<{ issued: string[]; previous: string[] }> {
  const [issued, previous] = await Promise.all([
    issuedImportSkus(payload, prefix),
    previousProductSkus(payload, prefix),
  ])
  return { issued, previous }
}
