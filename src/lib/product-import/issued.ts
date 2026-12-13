import type { Payload } from 'payload'
import type { Pool } from 'pg'

// Own pool accessor, not `./service`: the Products hook imports this file, and
// the migrate service loads the config — it must not pull the upload dir (IMPORT_DIR).
const pool = (payload: Payload): Pool => (payload.db as unknown as { pool: Pool }).pool

/**
 * Articles ever given to rows of «Імпорт товарів» with this prefix (batch 26,
 * owner 14.12): kept on the row (`import_rows.data.issuedSku`) when the draft is
 * made, and never cleared — not by deleting the draft. Read by the article hook
 * so such a number is never given again (`nextSkuSeq`).
 */
export async function issuedImportSkus(payload: Payload, prefix: string): Promise<string[]> {
  if (!/^[A-Z0-9]{2,5}$/.test(prefix)) return []
  const r = await pool(payload).query<{ sku: string }>(
    `SELECT data->>'issuedSku' AS sku FROM import_rows WHERE data->>'issuedSku' LIKE $1`,
    [`${prefix}-%`],
  )
  return r.rows.map((x) => x.sku)
}
