/**
 * Fail-fast validation of required environment variables (deploy prep §5). A
 * missing var must stop the process at boot with a clear message naming what is
 * absent — not crash later with an opaque DB/secret error. Only variables the
 * app genuinely cannot start without are listed; everything else has a safe
 * default (DOMAIN, SITE_ENV, CLIENT_IP_HEADER, …).
 *
 * Secrets are never logged: the message lists variable NAMES and a short reason,
 * never their values.
 *
 * Checked at RUNTIME only (web via instrumentation.register, worker at startup,
 * migrate before init) — never at `next build`, which has no DATABASE_URL in the
 * Docker builder.
 */

const REQUIRED: { name: string; why: string }[] = [
  { name: 'DATABASE_URL', why: 'PostgreSQL connection (data, admin, search)' },
  { name: 'PAYLOAD_SECRET', why: 'Payload signing secret (sessions, tokens)' },
]

/** Names of required variables that are missing or blank in the given env. */
export function getMissingRequiredEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return REQUIRED.filter((r) => !env[r.name]?.trim()).map((r) => r.name)
}

/** Throw a clear, value-free error if any required variable is missing. */
export function assertRequiredEnv(env: NodeJS.ProcessEnv = process.env): void {
  const missing = REQUIRED.filter((r) => !env[r.name]?.trim())
  if (missing.length === 0) return
  const lines = missing.map((r) => `  - ${r.name}: ${r.why}`).join('\n')
  throw new Error(
    `Missing required environment variable(s):\n${lines}\n` +
      `Set them (see .env.example) before starting — refusing to boot.`,
  )
}
