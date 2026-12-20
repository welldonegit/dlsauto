import type { Pool } from 'pg'
import type { Payload } from 'payload'

/**
 * One ru products run at a time (STAGE_RU_1): the worker job «ru-auto» and the
 * `apply:ru-products --write / --revert` command take the same Postgres
 * advisory lock, so a command started by hand never races the job (worker and
 * a `docker exec` are separate processes). Busy → `{ ok: false }`, the caller
 * skips with a log line.
 */
const RU_LOCK_KEY = 2026122001

export async function withRuLock<T>(
  payload: Payload,
  fn: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false }> {
  const pool = (payload.db as unknown as { pool: Pool }).pool
  const client = await pool.connect()
  try {
    const r = await client.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) AS ok', [
      RU_LOCK_KEY,
    ])
    if (!r.rows[0]?.ok) return { ok: false }
    try {
      return { ok: true, value: await fn() }
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [RU_LOCK_KEY])
    }
  } finally {
    client.release()
  }
}
