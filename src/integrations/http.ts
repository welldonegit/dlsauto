/**
 * Shared HTTP helper for the integration modules (DEV_CONTEXT §3.6): one typed
 * JSON client with a timeout, bounded retries (network errors, 429 and 5xx) and
 * structured logging. External access from an integration goes through this —
 * never a raw fetch in a route handler or component. Server-side only.
 */

export class IntegrationError extends Error {
  readonly status?: number
  readonly cause?: unknown
  constructor(message: string, opts: { status?: number; cause?: unknown } = {}) {
    super(message)
    this.name = 'IntegrationError'
    this.status = opts.status
    this.cause = opts.cause
  }
}

/** Minimal fetch shape we rely on (global fetch is assignable; easy to mock). */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export type RequestOptions = {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  /** JSON body (object) — serialized and sent with application/json. */
  body?: unknown
  /** Total attempts = retries + 1. Default 2 (→ 3 attempts). */
  retries?: number
  /** Base backoff in ms (doubled per attempt). Default 300. */
  baseDelayMs?: number
  /** Per-attempt timeout in ms. Default 10000. */
  timeoutMs?: number
  /** Injected fetch (tests). Defaults to global fetch. */
  fetchImpl?: FetchLike
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Lightweight scoped logger — stderr/stdout, prefixed, no dependency. */
export function log(scope: string, level: 'info' | 'warn' | 'error', msg: string): void {
  const line = `[${scope}] ${msg}`
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.info(line)
}

const RETRYABLE = (status: number) => status === 429 || status >= 500

/**
 * Fetch JSON with timeout + retry. Retries network errors, 429 and 5xx with
 * exponential backoff; 4xx (except 429) fail immediately. Throws
 * {@link IntegrationError} on final failure.
 */
export async function requestJson<T>(
  scope: string,
  url: string,
  options: RequestOptions = {},
): Promise<T> {
  const {
    method = 'GET',
    headers = {},
    body,
    retries = 2,
    baseDelayMs = 300,
    timeoutMs = 10_000,
    fetchImpl = fetch,
  } = options

  const init: RequestInit = {
    method,
    headers: { Accept: 'application/json', ...headers },
  }
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body)
    init.headers = { 'Content-Type': 'application/json', ...init.headers }
  }

  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const res = await fetchImpl(url, { ...init, signal: controller.signal })
      clearTimeout(timer)
      if (!res.ok) {
        if (RETRYABLE(res.status) && attempt < retries) {
          log(scope, 'warn', `${method} ${url} → ${res.status}, retry ${attempt + 1}/${retries}`)
          lastError = new IntegrationError(`HTTP ${res.status}`, { status: res.status })
          await sleep(baseDelayMs * 2 ** attempt)
          continue
        }
        const text = await res.text().catch(() => '')
        throw new IntegrationError(`${method} ${url} → ${res.status} ${text.slice(0, 200)}`, {
          status: res.status,
        })
      }
      return (await res.json()) as T
    } catch (err) {
      clearTimeout(timer)
      if (err instanceof IntegrationError && err.status && !RETRYABLE(err.status)) throw err
      lastError = err
      if (attempt < retries) {
        log(
          scope,
          'warn',
          `${method} ${url} failed (${String(err)}), retry ${attempt + 1}/${retries}`,
        )
        await sleep(baseDelayMs * 2 ** attempt)
        continue
      }
    }
  }
  log(scope, 'error', `${method} ${url} failed after ${retries + 1} attempts`)
  throw new IntegrationError(`Request failed: ${method} ${url}`, { cause: lastError })
}
