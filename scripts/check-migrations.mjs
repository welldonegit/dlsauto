#!/usr/bin/env node
/**
 * Drift guard: the data model in code must not run ahead of the committed
 * migrations. Since dev schema-push is off (`push: false` in the postgres
 * adapter), a model change without a matching migration would otherwise only
 * surface at runtime in CI/Docker/prod. This check catches it in `pnpm quality`.
 *
 * How: `payload migrate:create --skip-empty` diffs the current code schema
 * against the latest `.json` snapshot in src/migrations. It runs with
 * `disableDBConnect` (no Postgres needed — CI-safe) and, with `--skip-empty`,
 * exits WITHOUT writing anything when there are no changes. If there IS drift it
 * writes a new `<ts>.json` + `<ts>.ts` and rewrites `index.ts`.
 *
 * So we snapshot the migrations dir, run the probe, and fail if anything new
 * appeared — printing the generated UP SQL so the diff is visible — then clean
 * up every generated artifact and restore `index.ts`. No commit side effects.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const migDir = path.join(root, 'src/migrations')
const indexPath = path.join(migDir, 'index.ts')

const before = new Set(fs.readdirSync(migDir))
const indexBefore = fs.readFileSync(indexPath, 'utf8')

// The Payload CLI loads the TS config through tsx (`tsImport` → loader hooks on
// Node's hooks thread) inside a top-level await. On Node 22 the main thread can
// run out of referenced handles while that import is still pending — mostly
// under CPU load — and Node exits with 13 «unsettled top-level await», no other
// output. A referenced no-op timer keeps the event loop alive; the CLI ends with
// process.exit() either way, and `timeout` stops a run that never ends.
// (Measured 14.12, 4 runs in parallel: exit 13 in 4 of 44 runs without it, 0 of 20 with it.)
const KEEP_ALIVE = 'data:text/javascript,setInterval(()=>{},1<<30)'
const res = spawnSync(
  process.execPath,
  [
    '--import',
    KEEP_ALIVE,
    path.join(root, 'node_modules/payload/bin.js'),
    'migrate:create',
    '__drift_check',
    '--skip-empty',
  ],
  {
    cwd: root,
    encoding: 'utf8',
    timeout: 300_000,
    env: { ...process.env, NODE_OPTIONS: '--no-deprecation' },
  },
)

const after = fs.readdirSync(migDir)
const created = after.filter((f) => !before.has(f))

// Restore the migrations dir to its pre-probe state regardless of outcome.
let generatedUpSql = ''
for (const f of created) {
  const full = path.join(migDir, f)
  if (f.endsWith('.ts')) {
    try {
      const body = fs.readFileSync(full, 'utf8')
      const m = body.match(/export async function up[\s\S]*?\n}/)
      if (m) generatedUpSql = m[0]
    } catch {
      /* ignore */
    }
  }
  fs.rmSync(full, { force: true })
}
if (fs.readFileSync(indexPath, 'utf8') !== indexBefore) {
  fs.writeFileSync(indexPath, indexBefore)
}

if (res.status !== 0 && created.length === 0) {
  // The probe itself failed (not a drift) — surface its output and fail loudly.
  console.error('check:migrations — migrate:create probe failed:\n')
  console.error(res.stdout || '')
  console.error(res.stderr || '')
  if (res.error) console.error(res.error.message)
  process.exit(res.status ?? 1)
}

if (created.length > 0) {
  console.error('\n✖ check:migrations — the data model is ahead of the committed migrations.\n')
  console.error('  A change to src/payload/** has no matching migration. Generate one:\n')
  console.error('      pnpm payload migrate:create <name>\n')
  console.error('  then apply it (pnpm db:migrate) and commit it in the SAME commit.\n')
  if (generatedUpSql) {
    console.error('  The missing migration would contain:\n')
    console.error(
      generatedUpSql
        .split('\n')
        .map((l) => `    ${l}`)
        .join('\n'),
    )
    console.error('')
  }
  process.exit(1)
}

console.log('✓ check:migrations — data model matches the committed migrations.')
