/**
 * The one place a lead is accepted (STAGE_LEADS §2). Order of checks:
 *   1. bot trap filled → pretend success, create nothing;
 *   2. server validation (phone, lengths, known keys only) → `invalid`;
 *   3. a repeat — same phone and type (for a vacancy reply: and the same vacancy)
 *      within {@link LEAD_DEDUPE_WINDOW_MS}, or the same lead already in flight
 *      (double click) → success, no second record;
 *   4. per-IP rate limit (the orders' in-memory limiter) → `rate_limited`;
 *   5. create the `leads` record → `server` if that fails; photos sent with it
 *      are attached only when they pass the rules in ./photos (same form session
 *      token, unattached, uploaded within the hour, ≤ 3) — others are ignored;
 *   6. manager email — its failure never fails the lead (DEV_CONTEXT §3.8).
 * The repeat check runs before the rate limit, so resubmitting the same lead
 * never burns the budget. All I/O is injected, so the flow is unit-tested.
 * Logs carry no personal data: the lead id, form and outcome only.
 */
import {
  LEAD_DEDUPE_WINDOW_MS,
  LEAD_RATE_LIMIT,
  LEAD_RATE_WINDOW_MS,
  type LeadType,
  type ValidLead,
  buildLeadMessage,
  isHoneypotFilled,
  validateLead,
  vacancyLine,
} from './validate'

/**
 * `counted: false` — accepted for the visitor (the form says «дякуємо») but no
 * new lead: the bot trap or a repeat inside the dedupe window. The client then
 * sends no `generate_lead` (polish 2). A new lead answers plain `{ ok: true }`.
 */
export type LeadResult =
  { ok: true; counted?: false } | { ok: false; error: 'invalid' | 'rate_limited' | 'server' }

export type LeadRecord = {
  type: LeadType
  phone: string
  name?: string
  message?: string
  product?: number
  /** `lead-photos` ids (STAGE_FORMS_24B). */
  photo?: number[]
  utm?: Record<string, string>
}

export type LeadProduct = { name: string; sku: string; path: string }

export type LeadDeps = {
  /**
   * True if a lead with this phone and type was created at or after `since`.
   * With `topic` (vacancy replies) only a lead whose message starts with that
   * line counts — see {@link vacancyLine}.
   */
  hasRecent(phone: string, type: LeadType, since: Date, topic?: string): Promise<boolean>
  create(data: LeadRecord): Promise<{ id: number | string }>
  /** Product for the lead (published, not hidden), or null. */
  findProduct(id: number): Promise<LeadProduct | null>
  /** Title (uk) of the published vacancy with this slug, or null. */
  findVacancy(slug: string): Promise<string | null>
  /** Of the requested photo ids, those this lead may attach (./photos rules). */
  claimPhotos?(ids: number[], token: string, now: number): Promise<number[]>
  /** Mark the photos as belonging to the lead (back-link on `lead-photos`). */
  attachPhotos?(leadId: number | string, ids: number[]): Promise<void>
  /** Per-IP limiter; true = allowed. */
  allow(key: string, opts: { limit: number; windowMs: number }): boolean
  ip(): Promise<string>
  utm(): Promise<Record<string, string> | undefined>
  /** Manager email; may throw — the lead stands regardless. */
  notify(lead: {
    id: number | string
    data: LeadRecord
    product: LeadProduct | null
    page?: string
  }): Promise<unknown>
  log(level: 'info' | 'warn' | 'error', msg: string): void
  now?(): number
}

/** Leads being written right now, by phone+type — a double click joins the first. */
const inFlight = new Map<string, Promise<LeadResult>>()

export function __resetLeadInFlight(): void {
  inFlight.clear()
}

export async function acceptLead(input: unknown, deps: LeadDeps): Promise<LeadResult> {
  const form = (input as { form?: unknown } | null)?.form
  const formTag = typeof form === 'string' ? form.slice(0, 20) : '?'

  if (input && typeof input === 'object' && isHoneypotFilled(input as { website?: unknown })) {
    deps.log('warn', `lead trap filled (form=${formTag}) — dropped`)
    return { ok: true, counted: false }
  }

  const v = validateLead(input)
  if (!v.ok) {
    deps.log('info', `lead rejected (form=${formTag}): ${v.error}`)
    return { ok: false, error: 'invalid' }
  }
  const lead = v.lead
  const key = `${lead.type}|${lead.phone}${lead.vacancy ? `|${lead.vacancy}` : ''}`

  const pending = inFlight.get(key)
  if (pending) {
    deps.log('info', `lead repeat in flight (form=${lead.form}) — joined`)
    return pending
  }

  const run = accept(lead, deps)
  inFlight.set(key, run)
  try {
    return await run
  } finally {
    inFlight.delete(key)
  }
}

async function accept(lead: ValidLead, deps: LeadDeps): Promise<LeadResult> {
  const now = deps.now?.() ?? Date.now()
  const vacancyTitle = lead.vacancy ? await deps.findVacancy(lead.vacancy).catch(() => null) : null
  const topic = lead.vacancy ? vacancyLine(lead.vacancy, vacancyTitle ?? undefined) : undefined

  try {
    const since = new Date(now - LEAD_DEDUPE_WINDOW_MS)
    if (await deps.hasRecent(lead.phone, lead.type, since, topic)) {
      deps.log('info', `lead repeat (form=${lead.form}) — no second record`)
      return { ok: true, counted: false }
    }
  } catch {
    deps.log('error', `lead repeat check failed (form=${lead.form})`)
    return { ok: false, error: 'server' }
  }

  const ip = await deps.ip()
  if (!deps.allow(`lead:${ip}`, { limit: LEAD_RATE_LIMIT, windowMs: LEAD_RATE_WINDOW_MS })) {
    deps.log('warn', `lead rate-limited (form=${lead.form})`)
    return { ok: false, error: 'rate_limited' }
  }

  const product = lead.productId ? await deps.findProduct(lead.productId).catch(() => null) : null
  const data: LeadRecord = { type: lead.type, phone: lead.phone }
  if (lead.name) data.name = lead.name
  const message = buildLeadMessage(lead, vacancyTitle ?? undefined)
  if (message) data.message = message
  if (product && lead.productId) data.product = lead.productId
  const utm = await deps.utm().catch(() => undefined)
  if (utm) data.utm = utm
  if (lead.photos?.length && lead.photoToken && deps.claimPhotos) {
    const ids = await deps.claimPhotos(lead.photos, lead.photoToken, now).catch(() => [])
    if (ids.length) data.photo = ids
  }

  let id: number | string
  try {
    id = (await deps.create(data)).id
  } catch {
    deps.log('error', `lead create failed (form=${lead.form})`)
    return { ok: false, error: 'server' }
  }
  deps.log('info', `lead ${id} created (form=${lead.form}, type=${lead.type})`)
  if (data.photo?.length && deps.attachPhotos) {
    await deps.attachPhotos(id, data.photo).catch(() => {
      deps.log('error', `lead ${id} photo back-link failed — photos kept on the lead`)
    })
  }

  try {
    await deps.notify({ id, data, product, page: lead.page })
  } catch {
    deps.log('error', `lead ${id} notify failed — lead kept`)
  }
  return { ok: true }
}
