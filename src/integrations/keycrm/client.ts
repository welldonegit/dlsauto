/**
 * Typed KeyCRM HTTP client (stage 6, DEV_CONTEXT §6, Р22). Every call goes
 * through ONE process-wide limiter: KeyCRM allows 20 requests / min per key, so
 * calls are spaced ≥ 3 s (a queue, not a burst). 429 and 5xx (and network
 * errors) are retried with a growing pause; other 4xx fail at once with a
 * {@link KeycrmError}. Logs carry method, path, status and timing only — never a
 * request/response body, so no buyer data reaches the logs (PD redacted from
 * error text too). Server-side only.
 */
import { type FetchLike, log } from '@/integrations/http'

const SCOPE = 'keycrm'

export class KeycrmError extends Error {
  readonly status?: number
  /** Parsed error body (Laravel-style `{ message, errors }`), if any. */
  readonly body?: unknown
  constructor(message: string, opts: { status?: number; body?: unknown } = {}) {
    super(message)
    this.name = 'KeycrmError'
    this.status = opts.status
    this.body = opts.body
  }
}

/** Write attempted through a read-only client (scripts, dry runs). */
export class KeycrmReadOnlyError extends KeycrmError {
  constructor(method: string, path: string) {
    super(`read-only KeyCRM client refused ${method} ${path}`)
    this.name = 'KeycrmReadOnlyError'
  }
}

const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// ---------------------------------------------------------------- limiter

export type Limiter = {
  /** Run `fn` when its turn comes — at least `minIntervalMs` after the previous start. */
  schedule<T>(fn: () => Promise<T>): Promise<T>
  /** Non-blocking: start now if the gap has passed, else `null` (checkout check). */
  tryNow<T>(fn: () => Promise<T>): Promise<T> | null
}

/**
 * Serial queue with a minimum gap between call STARTS. Process-wide by default
 * ({@link sharedLimiter}); tests inject their own clock/sleep.
 */
export function createLimiter(opts: {
  minIntervalMs: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}): Limiter {
  const now = opts.now ?? Date.now
  const sleep = opts.sleep ?? sleepReal
  let last = -Infinity
  let busy = 0
  let queue: Promise<unknown> = Promise.resolve()

  return {
    schedule<T>(fn: () => Promise<T>): Promise<T> {
      busy += 1
      const run = queue.then(async () => {
        const wait = last + opts.minIntervalMs - now()
        if (wait > 0) await sleep(wait)
        last = now()
        try {
          return await fn()
        } finally {
          busy -= 1
        }
      })
      queue = run.catch(() => {})
      return run
    },
    tryNow<T>(fn: () => Promise<T>): Promise<T> | null {
      if (busy > 0 || now() - last < opts.minIntervalMs) return null
      last = now()
      return fn()
    },
  }
}

/** Default spacing: 3.5 s → ≤ 17 calls/min, leaving room for checkout checks (Р22). */
export const KEYCRM_MIN_INTERVAL_MS = Number(process.env.KEYCRM_MIN_INTERVAL_MS) || 3_500

let shared: Limiter | null = null
export function sharedLimiter(): Limiter {
  shared ??= createLimiter({ minIntervalMs: KEYCRM_MIN_INTERVAL_MS })
  return shared
}

// ---------------------------------------------------------------- redaction

/** Strip emails and phone-like digit runs from text that may echo request data. */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\+?\d[\d\s()-]{8,}\d/g, '[phone]')
}

// ---------------------------------------------------------------- client

export type Query = Record<
  string,
  string | number | boolean | Record<string, string | number | boolean> | undefined
>

/** `{ limit: 50, filter: { offers_sku: 'a,b' } }` → `limit=50&filter[offers_sku]=a,b`. */
export function buildQuery(q: Query = {}): string {
  const parts: string[] = []
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined) continue
    if (typeof v === 'object') {
      for (const [fk, fv] of Object.entries(v)) {
        parts.push(`${k}[${encodeURIComponent(fk)}]=${encodeURIComponent(String(fv))}`)
      }
    } else {
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    }
  }
  return parts.join('&')
}

export type KeycrmClient = {
  get<T>(path: string, query?: Query, opts?: CallOptions): Promise<T>
  post<T>(path: string, body: unknown, opts?: CallOptions): Promise<T>
  put<T>(path: string, body: unknown, opts?: CallOptions): Promise<T>
}

export type CallOptions = {
  /** Per-attempt timeout (ms). Default 15 000. */
  timeoutMs?: number
  /** Retries on 429/5xx/network. Default 3. 0 for the checkout check. */
  retries?: number
  /** Skip the queue: start now or throw `KeycrmError('busy')` (checkout check). */
  noWait?: boolean
}

export type ClientOptions = {
  baseUrl: string
  apiKey: string
  fetchImpl?: FetchLike
  limiter?: Limiter
  sleep?: (ms: number) => Promise<void>
  /** Retry pauses (ms) — growing; the last repeats. Default 5 s, 15 s, 45 s. */
  backoffMs?: number[]
  /** Refuse POST/PUT (link-ids dry run and any read-only tool). */
  readOnly?: boolean
}

const RETRYABLE = (status: number) => status === 429 || status >= 500

export function createKeycrmClient(opts: ClientOptions): KeycrmClient {
  const fetchImpl = opts.fetchImpl ?? fetch
  const limiter = opts.limiter ?? sharedLimiter()
  const sleep = opts.sleep ?? sleepReal
  const backoff = opts.backoffMs ?? [5_000, 15_000, 45_000]

  async function attempt<T>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    url: string,
    body: unknown,
    timeoutMs: number,
  ): Promise<T> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const started = Date.now()
    try {
      const res = await fetchImpl(url, {
        method,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${opts.apiKey}`,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      })
      const ms = Date.now() - started
      const text = await res.text().catch(() => '')
      let parsed: unknown = undefined
      try {
        parsed = text ? JSON.parse(text) : undefined
      } catch {
        parsed = undefined
      }
      if (!res.ok) {
        log(SCOPE, 'warn', `${method} ${path} → ${res.status} (${ms} ms)`)
        throw new KeycrmError(`${method} ${path} → ${res.status} ${redact(text.slice(0, 300))}`, {
          status: res.status,
          body: parsed,
        })
      }
      log(SCOPE, 'info', `${method} ${path} → ${res.status} (${ms} ms)`)
      return parsed as T
    } finally {
      clearTimeout(timer)
    }
  }

  async function call<T>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    query: Query | undefined,
    body: unknown,
    co: CallOptions = {},
  ): Promise<T> {
    if (opts.readOnly && method !== 'GET') throw new KeycrmReadOnlyError(method, path)
    const qs = buildQuery(query)
    const url = `${opts.baseUrl}${path}${qs ? `?${qs}` : ''}`
    const timeoutMs = co.timeoutMs ?? 15_000
    const retries = co.retries ?? 3

    for (let i = 0; ; i += 1) {
      const run = () => attempt<T>(method, path, url, body, timeoutMs)
      try {
        if (co.noWait) {
          const p = limiter.tryNow(run)
          if (!p) throw new KeycrmError('busy: rate limiter gap not passed')
          return await p
        }
        return await limiter.schedule(run)
      } catch (err) {
        const status = err instanceof KeycrmError ? err.status : undefined
        const retryable = status !== undefined ? RETRYABLE(status) : !(err instanceof KeycrmError) // network/abort
        if (!retryable || i >= retries) {
          if (!(err instanceof KeycrmError)) {
            log(SCOPE, 'warn', `${method} ${path} failed: ${String(err)}`)
            throw new KeycrmError(`${method} ${path} failed: ${String(err)}`)
          }
          throw err
        }
        const pause = backoff[Math.min(i, backoff.length - 1)]
        log(SCOPE, 'warn', `${method} ${path} retry ${i + 1}/${retries} in ${pause} ms`)
        await sleep(pause)
      }
    }
  }

  return {
    get: (path, query, co) => call('GET', path, query, undefined, co),
    post: (path, body, co) => call('POST', path, undefined, body, co),
    put: (path, body, co) => call('PUT', path, undefined, body, co),
  }
}
