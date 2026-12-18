/**
 * Prom public API — products (Р92, STAGE_PRICE_SYNC_1). Spec copy:
 * docs/integrations/prom/public-api/ (`POST /products/edit`,
 * `PostProductRequestBody.yaml`, `PostProductResponse.yaml`). The site sends
 * ONLY `{ id, price }` — presence, quantity, texts are never sent (owner probe
 * 18.12 on ACT06-0001: only the price changed). Auth: `Authorization: Bearer
 * PROM_API_TOKEN` (token rights: «Продукти та групи — читання та запис»).
 * Limits are not described by Prom: ≤ 100 per call, ≥ 3 s between calls,
 * 429 / 5xx / network — retried by {@link requestJson}.
 */
import { createLimiter, type Limiter } from '@/integrations/keycrm/client'
import { type FetchLike, IntegrationError, requestJson } from '@/integrations/http'

export const PROM_DEFAULT_BASE_URL = 'https://my.prom.ua/api/v1'
export const PROM_EDIT_MAX = 100
export const PROM_MIN_INTERVAL_MS = 3_000

export type PromConfig = { token: string; baseUrl: string }

/** Null without a token. `PROM_API_URL` — only to point at a local stub. */
export function promApiConfig(env: NodeJS.ProcessEnv = process.env): PromConfig | null {
  const token = (env.PROM_API_TOKEN ?? '').trim()
  if (!token) return null
  return {
    token,
    baseUrl: (env.PROM_API_URL ?? '').trim().replace(/\/+$/, '') || PROM_DEFAULT_BASE_URL,
  }
}

export type PromPrice = { id: number; price: number }

/** `{ processed_ids, errors, warnings }` — errors / warnings keyed by listing id. */
export type PromEditResult = {
  processed: number[]
  errors: Record<string, string>
  warnings: Record<string, string>
}

const text = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v))

function byId(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object') return {}
  // `errors` is an object keyed by id; tolerate an array of { id, … } too.
  if (Array.isArray(v)) {
    const out: Record<string, string> = {}
    for (const x of v)
      if (x && typeof x === 'object' && 'id' in x) out[String((x as { id: unknown }).id)] = text(x)
    return out
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, text(x)]))
}

export function parseEditResponse(body: unknown): PromEditResult {
  const b = (body ?? {}) as Record<string, unknown>
  if (!Array.isArray(b.processed_ids) && !b.errors)
    throw new IntegrationError(`Prom: unexpected answer ${text(body).slice(0, 200)}`)
  return {
    processed: (Array.isArray(b.processed_ids) ? b.processed_ids : []).map(Number),
    errors: byId(b.errors),
    warnings: byId(b.warnings),
  }
}

export type PromClient = { editPrices(items: PromPrice[]): Promise<PromEditResult> }

export function createPromClient(
  cfg: PromConfig,
  opts: { fetchImpl?: FetchLike; limiter?: Limiter; baseDelayMs?: number } = {},
): PromClient {
  const limiter = opts.limiter ?? createLimiter({ minIntervalMs: PROM_MIN_INTERVAL_MS })
  return {
    async editPrices(items) {
      if (items.length > PROM_EDIT_MAX)
        throw new IntegrationError(`Prom: at most ${PROM_EDIT_MAX} per call`)
      // Only id + price, whatever the caller passed.
      const body = items.map(({ id, price }) => ({ id, price }))
      const res = await limiter.schedule(() =>
        requestJson<unknown>('prom', `${cfg.baseUrl}/products/edit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${cfg.token}` },
          body,
          retries: 2,
          baseDelayMs: opts.baseDelayMs ?? 3_000,
          timeoutMs: 20_000,
          fetchImpl: opts.fetchImpl,
        }),
      )
      return parseEditResponse(res)
    },
  }
}
