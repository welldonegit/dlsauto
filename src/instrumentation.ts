/**
 * Next instrumentation hook — runs once when the server boots (runtime), never
 * during `next build`. We use it to fail fast on missing required env vars
 * (deploy prep §5): a misconfigured container stops immediately with a clear
 * message instead of crashing later on the first DB query or Payload init.
 */
export async function register(): Promise<void> {
  // Only the Node.js server runtime (not the edge runtime) needs the DB/secret.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { assertRequiredEnv } = await import('@/lib/env-validate')
  assertRequiredEnv()
}
