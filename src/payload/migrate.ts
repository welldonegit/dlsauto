import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Pool } from 'pg'

/**
 * Standard migration runner — `pnpm db:migrate` and the Docker one-shot
 * `migrate` service both call this instead of the raw `payload migrate` CLI.
 *
 * Why it exists: after `next dev` dynamically pushes schema, Payload writes a
 * `batch: -1` "dev" marker row into `payload_migrations`. The stock
 * `payload migrate` command then shows an interactive prompt — "you've run in
 * dev mode… data loss will occur. Would you like to proceed? (y/N)" (see
 * `@payloadcms/drizzle/dist/migrate.js`). That prompt blocks forever whenever
 * stdin is not a TTY: CI, Docker, devcontainers, any piped shell. The plain
 * `migrate` command never forwards `--force-accept-warning` to the adapter, so
 * there is no flag to silence it.
 *
 * This runner removes the stale dev marker first — equivalent to answering
 * "yes": the committed migration files are the source of truth — then runs the
 * chain non-interactively. On a fresh database (CI / Docker / prod) there is no
 * marker, so this is a plain, full migrate. Lives under `src/` (not `scripts/`)
 * so it ships in the worker image, which copies `src` but not `scripts`.
 *
 * Cold-start robustness (deploy prep §2): everything runs inside `main()` with a
 * single `.catch` + explicit exit — NOT as top-level `await`. Previously a top-
 * level `await payload.init(...)` that never settled (node-postgres' pool waits
 * forever when Postgres momentarily refuses connections right after its
 * healthcheck flips to healthy) made Node drain the loop and die with the
 * cryptic "Detected unsettled top-level await", occasionally on a cold boot; a
 * re-run then passed. The fix is threefold: (1) wait for Postgres with a raw
 * pool that has a connection *timeout*, so a refusal becomes an error, not an
 * infinite hang; (2) retry that wait a bounded number of times with backoff, so
 * the cold-start race self-heals inside the one-shot container; (3) handle the
 * promise explicitly so any failure exits non-zero with a clear message instead
 * of the unsettled-TLA warning. web/worker gate on this service completing
 * successfully, so web never starts until migrations have applied.
 */

// Minimal, dependency-free `.env` loader (mirrors scripts/load-env). The raw
// `payload migrate` CLI gets env via Next's loadEnv(); a plain tsx entry does
// not, so we load it here. The real environment always wins — in Docker there
// is no `.env` and env is injected by compose.
try {
  for (const line of readFileSync(path.resolve('.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
} catch {
  // no `.env` (server/CI) — rely on the real environment
}

// How many times to wait for Postgres to accept a connection on a cold start,
// and how long between attempts. Bounded so the one-shot container fails with a
// clear error instead of hanging if the DB never comes up.
const DB_WAIT_RETRIES = Number(process.env.MIGRATE_DB_WAIT_RETRIES) || 10
const DB_WAIT_INTERVAL_MS = Number(process.env.MIGRATE_DB_WAIT_INTERVAL_MS) || 2000

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Wait until Postgres answers `SELECT 1`. Uses a short per-attempt connection
 * timeout so a momentary refusal errors (and is retried) rather than hanging the
 * process forever — the root cause of the unsettled-top-level-await crash.
 */
async function waitForPostgres(connectionString: string): Promise<void> {
  let lastErr: unknown
  for (let attempt = 1; attempt <= DB_WAIT_RETRIES; attempt++) {
    const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 3000 })
    try {
      await pool.query('SELECT 1')
      await pool.end().catch(() => {})
      if (attempt > 1) console.log(`[migrate] Postgres reachable on attempt ${attempt}.`)
      return
    } catch (err) {
      lastErr = err
      await pool.end().catch(() => {})
      const msg = err instanceof Error ? err.message : String(err)
      console.log(
        `[migrate] Postgres not ready (attempt ${attempt}/${DB_WAIT_RETRIES}): ${msg}. Retrying in ${DB_WAIT_INTERVAL_MS}ms…`,
      )
      if (attempt < DB_WAIT_RETRIES) await sleep(DB_WAIT_INTERVAL_MS)
    }
  }
  const msg = lastErr instanceof Error ? lastErr.message : String(lastErr)
  throw new Error(`Postgres did not accept a connection after ${DB_WAIT_RETRIES} attempts: ${msg}`)
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set — cannot run migrations.')
  }
  if (!process.env.PAYLOAD_SECRET) {
    throw new Error('PAYLOAD_SECRET is not set — cannot run migrations.')
  }

  // Suppress dev schema-push while this process initialises the adapter: the
  // postgres adapter only pushes when NODE_ENV !== 'production' AND
  // PAYLOAD_MIGRATING !== 'true' (see @payloadcms/db-postgres/dist/connect.js).
  process.env.PAYLOAD_MIGRATING = 'true'

  // Bounded wait for the DB to accept connections (cold-start race). Timeout +
  // retry turns the previously-fatal hang into a self-healing wait.
  await waitForPostgres(connectionString)

  const { default: payload } = await import('payload')
  const { default: config } = await import('../payload.config')

  await payload.init({ config, disableOnInit: true })

  // Drop the `next dev` push marker (batch -1) so migrate runs without the
  // interactive confirmation. Guarded: on a fresh DB the table does not exist yet.
  try {
    const { docs } = await payload.delete({
      collection: 'payload-migrations',
      where: { batch: { equals: -1 } },
    })
    if (docs.length > 0) {
      payload.logger.info(`Cleared ${docs.length} dev-push marker row(s) before migrating.`)
    }
  } catch {
    // `payload_migrations` not created yet on an empty DB — nothing to clear.
  }

  await payload.db.migrate()
  payload.logger.info('Done.')
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(`[migrate] FAILED: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  })
