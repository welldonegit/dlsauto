#!/usr/bin/env node
/**
 * check:env — every environment variable the code reads must reach the code
 * (CLAUDE.md «Известные грабли», 03.12). docker compose passes into a container
 * ONLY the variables listed under the service's `environment:`; a variable that
 * is missing there is silently undefined on the server (monoPay, email, Nova
 * Poshta were found dead this way).
 *
 * Fails when the code reads a variable that is
 *   1) not in `.env.example` (an active `VAR=` or a commented `# VAR=` line), or
 *   2) not in the `environment:` of a compose service that runs that code, in
 *      BOTH deploy/dokploy/stage.compose.yml and prod.compose.yml.
 *
 * Which service runs which code — by the import graph from each entry point:
 *   web     — src/app/**, src/middleware.ts, src/instrumentation.ts, src/payload.config.ts
 *   worker  — src/worker/index.ts + scripts/*.ts (ops scripts run in the worker
 *             container: `docker exec <worker> pnpm import:prom …`, DEPLOY §9)
 *   migrate — src/payload/migrate.ts
 * `scripts/*.mjs` are local/CI tools: only rule 1 applies.
 * Tests (*.test.ts) are ignored. Exceptions — EXCEPTIONS below, each with a reason.
 *
 *   node scripts/check-env.mjs [--compose=a.yml,b.yml]   (the flag is for testing the guard)
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..')
const rel = (p) => relative(ROOT, p)

const composeArg = process.argv.find((a) => a.startsWith('--compose='))
const COMPOSE_FILES = composeArg
  ? composeArg.slice('--compose='.length).split(',')
  : ['deploy/dokploy/stage.compose.yml', 'deploy/dokploy/prod.compose.yml']

/** Variables that never come from compose/.env.example. */
const EXCEPTIONS = {
  NODE_ENV: 'set by the image / Next itself (compose sets it as a literal)',
  NEXT_RUNTIME: 'set by Next at runtime (nodejs / edge)',
  NEXT_PUBLIC_BUILD_SHA: 'build variable (passed as a build arg, compose re-exports it)',
  BUILD_SHA: 'build variable — fallback name of NEXT_PUBLIC_BUILD_SHA',
  NEXT_PUBLIC_SITE_URL: 'local dev fallback of the site origin; the server uses DOMAIN',
  MONOPAY_WEBHOOK_PUBKEY:
    'legacy fallback only — the monoPay key lives in the DB (settings), not in env (STAGE_MONOPAY)',
  BASE_URL: 'local/CI check scripts (check-seo, lighthouse, screenshots) — not run in containers',
  THRESHOLD: 'local Lighthouse script',
  SEO_CONCURRENCY: 'local check:seo script',
  PROM_SKU_MAP_OUT: 'local override of the import mapping file path (dev only)',
}

/** Per compose file (by file name): variables a service deliberately does not get there. */
const FILE_EXCEPTIONS = {
  'prod.compose.yml': {
    BASIC_AUTH_USER: 'prod is public — no site-wide password (deploy prep §4)',
    BASIC_AUTH_PASSWORD: 'prod is public — no site-wide password (deploy prep §4)',
  },
}

// ---------------------------------------------------------------- source files

function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === 'migrations') continue
      walk(p, out)
    } else if (/\.(ts|tsx|mjs|js)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name)) {
      out.push(p)
    }
  }
  return out
}

const srcFiles = walk(join(ROOT, 'src'))
const scriptFiles = readdirSync(join(ROOT, 'scripts'))
  .filter((n) => /\.(ts|mjs)$/.test(n))
  .map((n) => join(ROOT, 'scripts', n))
const allFiles = [...srcFiles, ...scriptFiles]

/** Variables a file READS (assignments like `process.env.X = …` are not reads). */
function readsOf(text) {
  const vars = new Set()
  const patterns = [
    /process\.env\.([A-Z][A-Z0-9_]*)\b(?!\s*=(?!=))/g,
    /process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g,
    // functions taking `env: NodeJS.ProcessEnv = process.env` (keycrm config, env-validate)
    /(?<![.\w])env\.([A-Z][A-Z0-9_]{2,})\b(?!\s*=(?!=))/g,
  ]
  for (const re of patterns) for (const m of text.matchAll(re)) vars.add(m[1])
  return vars
}

// ---------------------------------------------------------------- import graph

const EXT = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx']
function resolveImport(from, spec) {
  let base
  if (spec.startsWith('@/')) base = join(ROOT, 'src', spec.slice(2))
  else if (spec.startsWith('.')) base = resolve(dirname(from), spec)
  else return null
  for (const e of EXT) {
    const p = base + e
    if (existsSync(p) && statSync(p).isFile()) return p
  }
  return null
}

const cache = new Map()
function fileInfo(p) {
  if (!cache.has(p)) {
    const text = readFileSync(p, 'utf8')
    const deps = []
    for (const m of text.matchAll(
      /(?:from\s+|import\s+|import\(\s*|export\s+\*\s+from\s+)['"]([^'"]+)['"]/g,
    )) {
      const r = resolveImport(p, m[1])
      if (r) deps.push(r)
    }
    cache.set(p, { reads: readsOf(text), deps })
  }
  return cache.get(p)
}

function reachable(roots) {
  const seen = new Set()
  const stack = [...roots]
  while (stack.length) {
    const p = stack.pop()
    if (seen.has(p) || /\.(test|spec)\.tsx?$/.test(p)) continue
    seen.add(p)
    for (const d of fileInfo(p).deps) stack.push(d)
  }
  return seen
}

const SERVICES = {
  web: [
    ...srcFiles.filter((p) => rel(p).startsWith('src/app/')),
    join(ROOT, 'src/middleware.ts'),
    join(ROOT, 'src/instrumentation.ts'),
    join(ROOT, 'src/payload.config.ts'),
  ].filter(existsSync),
  worker: [join(ROOT, 'src/worker/index.ts'), ...scriptFiles.filter((p) => p.endsWith('.ts'))],
  migrate: [join(ROOT, 'src/payload/migrate.ts')],
}

/** var → [files] for a set of files. */
function readsIn(files) {
  const map = new Map()
  for (const f of files) {
    for (const v of fileInfo(f).reads) {
      if (!map.has(v)) map.set(v, [])
      map.get(v).push(rel(f))
    }
  }
  return map
}

// ---------------------------------------------------------------- .env.example, compose

const envExample = readFileSync(join(ROOT, '.env.example'), 'utf8')
const exampleVars = new Set(
  [...envExample.matchAll(/^\s*#?\s*([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]),
)

/** `environment:` keys per service of a compose file (plain line parser — the files are ours). */
function composeEnv(file) {
  const lines = readFileSync(resolve(ROOT, file), 'utf8').split('\n')
  const out = {}
  let service = null
  let inEnv = false
  for (const line of lines) {
    const svc = /^ {2}([a-z][\w-]*):\s*$/.exec(line)
    if (svc) {
      service = svc[1]
      out[service] = new Set()
      inEnv = false
      continue
    }
    if (/^\S/.test(line)) {
      service = null
      continue
    }
    if (!service) continue
    if (/^ {4}environment:\s*$/.test(line)) {
      inEnv = true
      continue
    }
    if (/^ {4}\S/.test(line)) inEnv = false
    const kv = inEnv && /^ {6}([A-Z][A-Z0-9_]*):/.exec(line)
    if (kv) out[service].add(kv[1])
  }
  return out
}

// ---------------------------------------------------------------- checks

const problems = []
const all = readsIn(allFiles)
for (const [v, files] of all) {
  if (EXCEPTIONS[v] || exampleVars.has(v)) continue
  problems.push(`${v}: read by code (${files[0]}) but missing in .env.example`)
}

for (const file of COMPOSE_FILES) {
  const env = composeEnv(file)
  const fileEx = FILE_EXCEPTIONS[basename(file)] ?? {}
  for (const [svc, roots] of Object.entries(SERVICES)) {
    const reads = readsIn(reachable(roots))
    const have = env[svc]
    if (!have) {
      problems.push(`${file}: service "${svc}" not found`)
      continue
    }
    for (const [v, files] of reads) {
      if (EXCEPTIONS[v] || fileEx[v] || have.has(v)) continue
      problems.push(`${file}: ${svc} runs code reading ${v} (${files[0]}) — not in its environment`)
    }
  }
}

if (problems.length) {
  console.error(`✗ check:env — ${problems.length} problem(s):\n  ${problems.join('\n  ')}`)
  console.error(
    '\nAdd the variable to .env.example and pass it (`VAR: ${VAR:-}`) to the compose service that reads it,\nor list it in EXCEPTIONS of scripts/check-env.mjs with a reason.',
  )
  process.exit(1)
}
console.log(
  `✓ check:env — ${all.size} variables read by code are in .env.example and reach their services (${COMPOSE_FILES.length} compose files)`,
)
