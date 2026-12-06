/**
 * Lead intake rules (STAGE_LEADS §2, DEV_CONTEXT §4 `leads`, §5 «Заявки»). Pure:
 * which site form maps to which lead type, the server-side check of a submitted
 * form (phone required and valid, lengths capped, unknown keys dropped), the
 * Ukrainian phone normalisation to `+380XXXXXXXXX`, the bot trap and the message
 * text stored on the lead. No I/O — the action wires these to Payload.
 */

/** Lead types — DEV_CONTEXT §4 `leads.type`. */
export type LeadType = 'callback' | 'ask-about-part' | 'sto'

/**
 * Site forms that create a lead → the type they create. The client names the
 * form, never the type: a forged request cannot pick an arbitrary type.
 */
export const LEAD_FORMS = {
  /** Footer «Замовити дзвінок» (phone only). */
  footer: 'callback',
  /** Header / mobile-menu «Замовити дзвінок» dialog (name + phone). */
  header: 'callback',
  /** «Контакти» → «Запитати про деталь». */
  contacts: 'ask-about-part',
  /** Empty search result → «Запитати про деталь» with the query filled in. */
  search: 'ask-about-part',
} as const satisfies Record<string, LeadType>

export type LeadForm = keyof typeof LEAD_FORMS

export function leadTypeForForm(form: unknown): LeadType | null {
  return typeof form === 'string' && Object.hasOwn(LEAD_FORMS, form)
    ? LEAD_FORMS[form as LeadForm]
    : null
}

/** Field caps (characters). Longer input is rejected, not cut. */
export const LEAD_LIMITS = {
  name: 100,
  car: 200,
  what: 1000,
  query: 200,
  page: 300,
} as const

/** What a form may send. Anything else is dropped by {@link validateLead}. */
export type LeadInput = {
  form: LeadForm
  phone: string
  name?: string
  /** «Марка і модель авто» (Контакти / search). */
  car?: string
  /** «Що шукаєте» (Контакти / search). */
  what?: string
  /** The search query the empty-result form was shown for. */
  query?: string
  /** Product id when the lead is about a product page. */
  productId?: number
  /** Path of the page the form was sent from (for the manager email). */
  page?: string
  /** Bot trap — a hidden field people never fill. */
  website?: string
}

export type ValidLead = {
  form: LeadForm
  type: LeadType
  phone: string
  name?: string
  car?: string
  what?: string
  query?: string
  productId?: number
  page?: string
}

export type LeadInvalid = 'form' | 'phone' | 'what' | 'too_long'

/**
 * Ukrainian number → `+380XXXXXXXXX`, or null when it is not one. Accepts what
 * the shared PhoneField sends (`+380…`) and the usual hand-typed forms:
 * `0XXXXXXXXX`, `380XXXXXXXXX`, `80XXXXXXXXX`, with any spacing/punctuation.
 */
export function normalizeUaPhone(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 32) return null
  const d = raw.replace(/\D/g, '')
  let national: string
  if (d.length === 12 && d.startsWith('380')) national = d.slice(3)
  else if (d.length === 11 && d.startsWith('80')) national = d.slice(2)
  else if (d.length === 10 && d.startsWith('0')) national = d.slice(1)
  else return null
  // 9 national digits after the trunk 0; an operator/area code never starts with 0.
  if (!/^[1-9]\d{8}$/.test(national)) return null
  return `+380${national}`
}

/** True when the bot trap is filled — the lead is silently dropped. */
export function isHoneypotFilled(input: { website?: unknown }): boolean {
  return typeof input.website === 'string' && input.website.trim() !== ''
}

/** Optional text field: trimmed, whitespace collapsed; '' → undefined; over cap → false. */
function text(v: unknown, cap: number): string | undefined | false {
  if (v == null) return undefined
  if (typeof v !== 'string') return false
  const s = v.replace(/\s+/g, ' ').trim()
  if (!s) return undefined
  return s.length > cap ? false : s
}

/**
 * The server check. Picks only the known keys (extra fields are dropped),
 * requires a valid phone, caps lengths, and requires «Що шукаєте» on the
 * ask-about-part forms (as their client validation does).
 */
export function validateLead(
  input: unknown,
): { ok: true; lead: ValidLead } | { ok: false; error: LeadInvalid } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'form' }
  const raw = input as Record<string, unknown>
  const type = leadTypeForForm(raw.form)
  if (!type) return { ok: false, error: 'form' }
  const form = raw.form as LeadForm

  const phone = normalizeUaPhone(raw.phone)
  if (!phone) return { ok: false, error: 'phone' }

  const name = text(raw.name, LEAD_LIMITS.name)
  const car = text(raw.car, LEAD_LIMITS.car)
  const what = text(raw.what, LEAD_LIMITS.what)
  const query = text(raw.query, LEAD_LIMITS.query)
  const page = text(raw.page, LEAD_LIMITS.page)
  if ([name, car, what, query, page].includes(false)) return { ok: false, error: 'too_long' }

  if (type === 'ask-about-part' && !what) return { ok: false, error: 'what' }

  const productId =
    typeof raw.productId === 'number' && Number.isSafeInteger(raw.productId) && raw.productId > 0
      ? raw.productId
      : undefined

  const lead: ValidLead = { form, type, phone }
  if (name) lead.name = name
  if (car) lead.car = car
  if (what) lead.what = what
  if (query) lead.query = query
  if (page && page.startsWith('/')) lead.page = page
  if (productId) lead.productId = productId
  return { ok: true, lead }
}

/** The lead's `message` (uk): the form's free-text fields, one per line. */
export function buildLeadMessage(lead: ValidLead): string | undefined {
  const lines = [
    lead.car ? `Авто: ${lead.car}` : '',
    lead.what ? `Що шукає: ${lead.what}` : '',
    lead.query && lead.query !== lead.what ? `Пошуковий запит: ${lead.query}` : '',
  ].filter(Boolean)
  return lines.length ? lines.join('\n') : undefined
}

/** First-touch UTM cookie (`dls_utm`, set client-side, 30 days) → lead.utm. */
export function parseUtmCookie(raw: string | undefined): Record<string, string> | undefined {
  if (!raw) return undefined
  try {
    const u = JSON.parse(decodeURIComponent(raw)) as Record<string, unknown>
    const out: Record<string, string> = {}
    for (const k of ['source', 'medium', 'campaign', 'content', 'term']) {
      if (u[k]) out[k] = String(u[k]).slice(0, 200)
    }
    return Object.keys(out).length ? out : undefined
  } catch {
    return undefined
  }
}

/** Same phone + same type inside this window = the same lead (no second record). */
export const LEAD_DEDUPE_WINDOW_MS = 10 * 60_000

/** Leads per client address in the window (same in-memory limiter as orders). */
export const LEAD_RATE_LIMIT = 5
export const LEAD_RATE_WINDOW_MS = 10 * 60_000
