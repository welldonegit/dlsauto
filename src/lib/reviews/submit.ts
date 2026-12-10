/**
 * Reviews from the site (STAGE_FORMS_24B, owner 10.12) — the rules and the flow
 * behind the `submitReview` server action, with all I/O injected (unit-tested).
 * The leads' protection (src/lib/leads/submit.ts), in the same order:
 *   1. bot trap filled → pretend success, create nothing;
 *   2. validation: name* ≤ 100, rating* 1–5, text* ≤ 1000, phone — optional,
 *      a Ukrainian number when given → `invalid`;
 *   3. a repeat — the same text (and product) within 10 min, or the same review
 *      in flight (double click) → success, no second record;
 *   4. per-IP rate limit (`review:<ip>`, the leads' limit and window) → `rate_limited`;
 *   5. create the review **unpublished** (`published = false`) → `server` on failure;
 *   6. manager email with the admin link — its failure never fails the review.
 * The product is kept only when it exists and is not hidden. Logs carry no
 * personal data.
 */
import {
  LEAD_DEDUPE_WINDOW_MS,
  LEAD_RATE_LIMIT,
  LEAD_RATE_WINDOW_MS,
  isHoneypotFilled,
  normalizeUaPhone,
} from '@/lib/leads/validate'

export const REVIEW_LIMITS = { author: 100, text: 1000 } as const

export type ReviewInput = {
  author: string
  rating: number
  text: string
  phone?: string
  productId?: number
  page?: string
  website?: string
}

export type ValidReview = {
  author: string
  rating: number
  text: string
  phone?: string
  productId?: number
  page?: string
}

export type ReviewInvalid = 'form' | 'author' | 'rating' | 'text' | 'phone' | 'too_long'

export type ReviewResult =
  { ok: true } | { ok: false; error: 'invalid' | 'rate_limited' | 'server' }

export type ReviewRecord = {
  author: string
  rating: number
  text: string
  phone?: string
  product?: number
  published: false
}

export type ReviewProduct = { name: string; sku: string; path: string }

export type ReviewDeps = {
  /** True if a review with this text (and product) was created at or after `since`. */
  hasRecent(text: string, productId: number | undefined, since: Date): Promise<boolean>
  create(data: ReviewRecord): Promise<{ id: number | string }>
  /** Product (not hidden), or null. */
  findProduct(id: number): Promise<ReviewProduct | null>
  allow(key: string, opts: { limit: number; windowMs: number }): boolean
  ip(): Promise<string>
  notify(review: {
    id: number | string
    data: ReviewRecord
    product: ReviewProduct | null
    page?: string
  }): Promise<unknown>
  log(level: 'info' | 'warn' | 'error', msg: string): void
  now?(): number
}

const oneLine = (v: unknown, cap: number): string | undefined | false => {
  if (v == null) return undefined
  if (typeof v !== 'string') return false
  const s = v.replace(/\s+/g, ' ').trim()
  if (!s) return undefined
  return s.length > cap ? false : s
}

/** Multi-line text: line breaks kept, runs of blank lines cut to one. */
const block = (v: unknown, cap: number): string | undefined | false => {
  if (v == null) return undefined
  if (typeof v !== 'string') return false
  const s = v
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (!s) return undefined
  return s.length > cap ? false : s
}

export function validateReview(
  input: unknown,
): { ok: true; review: ValidReview } | { ok: false; error: ReviewInvalid } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'form' }
  const raw = input as Record<string, unknown>
  const author = oneLine(raw.author, REVIEW_LIMITS.author)
  const text = block(raw.text, REVIEW_LIMITS.text)
  if (author === false || text === false) return { ok: false, error: 'too_long' }
  if (!author) return { ok: false, error: 'author' }
  if (!text) return { ok: false, error: 'text' }
  const rating = raw.rating
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, error: 'rating' }
  }
  let phone: string | undefined
  if (typeof raw.phone === 'string' && raw.phone.trim() !== '') {
    const p = normalizeUaPhone(raw.phone)
    if (!p) return { ok: false, error: 'phone' }
    phone = p
  } else if (raw.phone != null && typeof raw.phone !== 'string') {
    return { ok: false, error: 'phone' }
  }
  const productId =
    typeof raw.productId === 'number' && Number.isSafeInteger(raw.productId) && raw.productId > 0
      ? raw.productId
      : undefined
  const page = oneLine(raw.page, 300)

  const review: ValidReview = { author, rating, text }
  if (phone) review.phone = phone
  if (productId) review.productId = productId
  if (page && page.startsWith('/')) review.page = page
  return { ok: true, review }
}

const inFlight = new Map<string, Promise<ReviewResult>>()

export function __resetReviewInFlight(): void {
  inFlight.clear()
}

export async function acceptReview(input: unknown, deps: ReviewDeps): Promise<ReviewResult> {
  if (input && typeof input === 'object' && isHoneypotFilled(input as { website?: unknown })) {
    deps.log('warn', 'review trap filled — dropped')
    return { ok: true }
  }
  const v = validateReview(input)
  if (!v.ok) {
    deps.log('info', `review rejected: ${v.error}`)
    return { ok: false, error: 'invalid' }
  }
  const r = v.review
  const key = `${r.productId ?? ''}|${r.text}`
  const pending = inFlight.get(key)
  if (pending) return pending
  const run = accept(r, deps)
  inFlight.set(key, run)
  try {
    return await run
  } finally {
    inFlight.delete(key)
  }
}

async function accept(r: ValidReview, deps: ReviewDeps): Promise<ReviewResult> {
  const now = deps.now?.() ?? Date.now()
  try {
    if (await deps.hasRecent(r.text, r.productId, new Date(now - LEAD_DEDUPE_WINDOW_MS))) {
      deps.log('info', 'review repeat — no second record')
      return { ok: true }
    }
  } catch {
    deps.log('error', 'review repeat check failed')
    return { ok: false, error: 'server' }
  }

  const ip = await deps.ip()
  if (!deps.allow(`review:${ip}`, { limit: LEAD_RATE_LIMIT, windowMs: LEAD_RATE_WINDOW_MS })) {
    deps.log('warn', 'review rate-limited')
    return { ok: false, error: 'rate_limited' }
  }

  const product = r.productId ? await deps.findProduct(r.productId).catch(() => null) : null
  const data: ReviewRecord = { author: r.author, rating: r.rating, text: r.text, published: false }
  if (r.phone) data.phone = r.phone
  if (product && r.productId) data.product = r.productId

  let id: number | string
  try {
    id = (await deps.create(data)).id
  } catch {
    deps.log('error', 'review create failed')
    return { ok: false, error: 'server' }
  }
  deps.log('info', `review ${id} created (unpublished)`)
  try {
    await deps.notify({ id, data, product, page: r.page })
  } catch {
    deps.log('error', `review ${id} notify failed — review kept`)
  }
  return { ok: true }
}
