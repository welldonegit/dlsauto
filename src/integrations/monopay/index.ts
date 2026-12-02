/**
 * monoPay integration (DEV_CONTEXT §6, STAGE_MONOPAY). Creates ONE payment
 * invoice per order (full card payment), reads an invoice status as a safety
 * net, and verifies the signed payment webhook. Token from env (`MONOPAY_TOKEN`);
 * with no token `isConfigured()` is false and the checkout treats «Карткою
 * онлайн» as "manager sends a payment link after confirmation" — the order is
 * still placed. Server-side only; the token never reaches the browser.
 *
 * The overriding rule is MINIMAL requests to monobank (it blocks on excess):
 * - one process-wide rate limiter spaces every call (`monopayRequest`);
 * - a 429 sets a cooldown and is NEVER auto-retried — the caller shows the
 *   buyer fallback «менеджер надішле посилання на оплату»;
 * - only network errors retry, at most once;
 * - the webhook public key is cached (DB) and refetched at most once / 10 min
 *   and only after a signature fails (`verifyWebhookWithRefresh`);
 * - every monobank request is logged with a running counter (§9).
 *
 * Webhook signature: monoPay signs the raw body with ECDSA (SHA-256); the base64
 * signature arrives in `X-Sign`. We verify it against the merchant public key
 * (base64-encoded PEM). Verify BEFORE trusting the body (DEV_CONTEXT §6).
 */
import { createVerify } from 'node:crypto'

import { type FetchLike, IntegrationError, log } from '@/integrations/http'

const API_BASE = 'https://api.monobank.ua/api/merchant'
const CCY_UAH = 980

/** Minimum gap between monobank calls, process-wide (ms). */
const MIN_INTERVAL_MS = Number(process.env.MONOPAY_MIN_INTERVAL_MS) || 500
/** After a 429 we stop calling monobank for this long (ms). */
const COOLDOWN_MS = Number(process.env.MONOPAY_COOLDOWN_MS) || 60_000
/** Public key is refetched at most once per this window (ms). */
const PUBKEY_REFETCH_MS = 10 * 60_000
const TIMEOUT_MS = 10_000

export type MonopayStatus =
  'created' | 'processing' | 'hold' | 'success' | 'failure' | 'reversed' | 'expired'

export type InvoiceBasketItem = { name: string; qty: number; sum: number; code?: string }

export type CreateInvoiceInput = {
  /** Amount in UAH (hryvnias) — converted to kopecks for the API. */
  amount: number
  /** Order reference (our order number). */
  reference: string
  /** Human description shown on the payment page. */
  destination?: string
  redirectUrl?: string
  webHookUrl?: string
  basket?: InvoiceBasketItem[]
  /** Invoice validity in seconds (default 3h — settings.payment.invoiceValidityHours). */
  validity?: number
}

export type CreateInvoiceResult = { invoiceId: string; pageUrl: string }

/** Subset of the invoice status payload we use (safety status check, §4). */
export type InvoiceStatusResult = {
  invoiceId: string
  status: MonopayStatus
  amount?: number
  ccy?: number
  reference?: string
  modifiedDate?: string
}

/** monoPay webhook body (subset we use). `status` drives order.payment.paid. */
export type MonopayWebhook = {
  invoiceId: string
  status: MonopayStatus
  amount?: number
  ccy?: number
  reference?: string
  modifiedDate?: string
}

/** Thrown on a 429 (or while in 429 cooldown). Never retried; caller shows the fallback. */
export class MonopayRateLimitedError extends Error {
  constructor(message = 'monopay rate limited (429)') {
    super(message)
    this.name = 'MonopayRateLimitedError'
  }
}

function tokenOf(override?: string): string {
  return override ?? process.env.MONOPAY_TOKEN ?? ''
}

export function isConfigured(override?: string): boolean {
  // §7: "is the token set" never calls monobank — it only looks at the variable.
  return tokenOf(override).length > 0
}

// ---------------------------------------------------------------- rate limiter
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

let requestCount = 0
let lastRequestAt = 0
let cooldownUntil = 0
let queue: Promise<void> = Promise.resolve()

/** Count of monobank requests made this process (for logging/report/tests). */
export function monopayRequestCount(): number {
  return requestCount
}

/** Test-only: reset the process-wide limiter/counter between cases. */
export function __resetClientState(): void {
  requestCount = 0
  lastRequestAt = 0
  cooldownUntil = 0
  queue = Promise.resolve()
}

/** Serialize + space out calls so request starts are at least MIN_INTERVAL_MS apart. */
function schedule<T>(fn: () => Promise<T>): Promise<T> {
  const spaced = queue.then(async () => {
    const wait = Math.max(0, lastRequestAt + MIN_INTERVAL_MS - Date.now())
    if (wait > 0) await sleep(wait)
    lastRequestAt = Date.now()
  })
  queue = spaced.catch(() => {})
  return spaced.then(fn)
}

type MonoRequest = {
  method: 'GET' | 'POST'
  path: string
  token?: string
  body?: unknown
  fetchImpl?: FetchLike
}

/**
 * One monobank call through the rate limiter. 429 → {@link MonopayRateLimitedError}
 * + cooldown, no retry. Network error → one retry. Other non-2xx → IntegrationError.
 */
async function monopayRequest<T>({
  method,
  path,
  token,
  body,
  fetchImpl,
}: MonoRequest): Promise<T> {
  if (Date.now() < cooldownUntil) {
    log('monopay', 'warn', `skipped ${method} ${path} — in 429 cooldown`)
    throw new MonopayRateLimitedError()
  }
  const doFetch = fetchImpl ?? fetch
  const url = `${API_BASE}${path}`
  const headers: Record<string, string> = { Accept: 'application/json', 'X-Token': tokenOf(token) }
  const init: RequestInit = { method, headers }
  if (body !== undefined) {
    init.body = JSON.stringify(body)
    headers['Content-Type'] = 'application/json'
  }

  return schedule(async () => {
    let attempt = 0
    for (;;) {
      requestCount += 1
      const n = requestCount
      log('monopay', 'info', `#${n} ${method} ${url}`)
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
      try {
        const res = await doFetch(url, { ...init, signal: controller.signal })
        clearTimeout(timer)
        if (res.status === 429) {
          cooldownUntil = Date.now() + COOLDOWN_MS
          log('monopay', 'warn', `#${n} 429 — cooldown ${COOLDOWN_MS}ms, no retry`)
          throw new MonopayRateLimitedError()
        }
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          throw new IntegrationError(
            `monopay ${method} ${url} → ${res.status} ${text.slice(0, 200)}`,
            {
              status: res.status,
            },
          )
        }
        return (await res.json()) as T
      } catch (err) {
        clearTimeout(timer)
        if (err instanceof MonopayRateLimitedError) throw err
        if (err instanceof IntegrationError && err.status) throw err // HTTP error — no retry
        // Network/abort error — one retry only (§6).
        if (attempt < 1) {
          attempt += 1
          log('monopay', 'warn', `#${n} ${method} ${url} network error, retry 1/1`)
          continue
        }
        throw new IntegrationError(`monopay ${method} ${url} failed`, { cause: err })
      }
    }
  })
}

// ---------------------------------------------------------------- API calls
export async function createInvoice(
  input: CreateInvoiceInput,
  opts: { token?: string; fetchImpl?: FetchLike } = {},
): Promise<CreateInvoiceResult> {
  const body = {
    amount: Math.round(input.amount * 100),
    ccy: CCY_UAH,
    merchantPaymInfo: {
      reference: input.reference,
      destination: input.destination ?? `Замовлення ${input.reference}`,
      ...(input.basket ? { basketOrder: input.basket } : {}),
    },
    ...(input.redirectUrl ? { redirectUrl: input.redirectUrl } : {}),
    ...(input.webHookUrl ? { webHookUrl: input.webHookUrl } : {}),
    validity: input.validity ?? 3 * 60 * 60,
  }
  return monopayRequest<CreateInvoiceResult>({
    method: 'POST',
    path: '/invoice/create',
    token: opts.token,
    body,
    fetchImpl: opts.fetchImpl,
  })
}

/** Safety status check (§4) — used only by the worker for invoices with no webhook. */
export async function getInvoiceStatus(
  invoiceId: string,
  opts: { token?: string; fetchImpl?: FetchLike } = {},
): Promise<InvoiceStatusResult> {
  return monopayRequest<InvoiceStatusResult>({
    method: 'GET',
    path: `/invoice/status?invoiceId=${encodeURIComponent(invoiceId)}`,
    token: opts.token,
    fetchImpl: opts.fetchImpl,
  })
}

/** Fetch the merchant public key (base64 PEM). One monobank request. */
export async function fetchPublicKey(
  opts: { token?: string; fetchImpl?: FetchLike } = {},
): Promise<string> {
  const res = await monopayRequest<{ key: string }>({
    method: 'GET',
    path: '/pubkey',
    token: opts.token,
    fetchImpl: opts.fetchImpl,
  })
  return res.key
}

// ---------------------------------------------------------------- webhook
/**
 * Verify a webhook. `rawBody` MUST be the exact bytes received (not re-serialized
 * JSON). `xSign` is the base64 `X-Sign` header. Returns false on any error (never
 * throws), so a bad signature is simply rejected.
 */
export function verifyWebhookSignature(
  rawBody: string,
  xSign: string,
  pubKeyBase64: string,
): boolean {
  if (!pubKeyBase64 || !xSign) return false
  try {
    const pubKeyPem = Buffer.from(pubKeyBase64, 'base64').toString('utf8')
    const verifier = createVerify('SHA256')
    verifier.update(rawBody)
    verifier.end()
    return verifier.verify(pubKeyPem, Buffer.from(xSign, 'base64'))
  } catch {
    return false
  }
}

/** Where the cached signing key lives (settings in production; a mock in tests). */
export type PubKeyStore = {
  getKey: () => Promise<{ key?: string | null; fetchedAt?: string | null }>
  setKey: (keyBase64: string, fetchedAtIso: string) => Promise<void>
}

/**
 * Verify a webhook, refetching the public key ONLY when verification fails AND
 * the last fetch was more than 10 min ago (§5) — a storm of bad signatures still
 * triggers at most one key fetch. Never throws; returns whether the signature is
 * valid. The fresh key is persisted via `store.setKey`.
 */
export async function verifyWebhookWithRefresh(
  rawBody: string,
  xSign: string,
  store: PubKeyStore,
  opts: { token?: string; fetchImpl?: FetchLike; now?: number; minRefetchMs?: number } = {},
): Promise<boolean> {
  const now = opts.now ?? Date.now()
  const minRefetch = opts.minRefetchMs ?? PUBKEY_REFETCH_MS
  const { key, fetchedAt } = await store.getKey()
  if (key && verifyWebhookSignature(rawBody, xSign, key)) return true

  const last = fetchedAt ? Date.parse(fetchedAt) : 0
  if (Number.isFinite(last) && now - last < minRefetch) {
    log('monopay', 'warn', 'bad webhook signature — pubkey refetch suppressed (<10 min)')
    return false
  }
  let fresh: string
  try {
    fresh = await fetchPublicKey({ token: opts.token, fetchImpl: opts.fetchImpl })
  } catch (err) {
    log('monopay', 'error', `pubkey fetch failed: ${String(err)}`)
    return false
  }
  await store.setKey(fresh, new Date(now).toISOString())
  return verifyWebhookSignature(rawBody, xSign, fresh)
}

/**
 * Out-of-order protection (§2, owner decision): apply a webhook event only when
 * its `modifiedDate` is strictly newer than the one already on record — a late
 * duplicate or a reordered earlier event is ignored, while a legitimate later
 * refund/cancel after «success» still wins. No stored date → always apply.
 */
export function shouldApplyWebhook(incoming?: string | null, stored?: string | null): boolean {
  if (!stored) return true
  const a = incoming ? Date.parse(incoming) : NaN
  const b = Date.parse(stored)
  if (Number.isNaN(a)) return false
  if (Number.isNaN(b)) return true
  return a > b
}

/** Map a monoPay status to whether the order counts as paid. */
export function isPaidStatus(status: MonopayStatus): boolean {
  return status === 'success'
}
