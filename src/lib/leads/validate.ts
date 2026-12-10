/**
 * Lead intake rules (STAGE_LEADS §2, DEV_CONTEXT §4 `leads`, §5 «Заявки»). Pure:
 * which site form maps to which lead type, the server-side check of a submitted
 * form (phone required and valid, lengths capped, unknown keys dropped), the
 * Ukrainian phone normalisation to `+380XXXXXXXXX`, the bot trap and the message
 * text stored on the lead. No I/O — the action wires these to Payload.
 */

import { LEAD_PHOTO_MAX, isPhotoToken } from './photos'

/** Lead types — DEV_CONTEXT §4 `leads.type`. */
export type LeadType = 'callback' | 'ask-about-part' | 'sto' | 'buyout' | 'car-order' | 'vacancy'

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
  /** Service dialog «Запис на СТО». */
  sto: 'sto',
  /** Service dialog «Ремонт паливної апаратури» — an СТО job too. */
  fuel: 'sto',
  /** Service dialog «Викуп авто на розбірку». */
  buyout: 'buyout',
  /** Service dialog «Пригін авто під замовлення». */
  'car-order': 'car-order',
  /** Vacancy page «Відгукнутись на вакансію» (STAGE_VACANCIES). */
  vacancy: 'vacancy',
} as const satisfies Record<string, LeadType>

export type LeadForm = keyof typeof LEAD_FORMS

/** The service dialogs (STAGE_SERVICE_DIALOGS) — their uk service name, the «Послуга» line. */
export const SERVICE_FORMS = {
  sto: 'Запис на СТО',
  fuel: 'Ремонт паливної апаратури',
  buyout: 'Викуп авто на розбірку',
  'car-order': 'Пригін авто під замовлення',
} as const satisfies Partial<Record<LeadForm, string>>

export type ServiceForm = keyof typeof SERVICE_FORMS

export function isServiceForm(form: unknown): form is ServiceForm {
  return typeof form === 'string' && Object.hasOwn(SERVICE_FORMS, form)
}

/** Service forms where «Авто» is required (buyout: the car; car-order: the car wanted). */
const CAR_REQUIRED: readonly LeadForm[] = ['buyout', 'car-order']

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
  /** Multi-line service-dialog field («Що потрібно зробити», «Що турбує», «Стан авто»). */
  comment: 1000,
  budget: 100,
  /** Vacancy slug (the server looks the title up itself). */
  vacancy: 100,
} as const

/** What a form may send. Anything else is dropped by {@link validateLead}. */
export type LeadInput = {
  form: LeadForm
  phone: string
  name?: string
  /** «Марка і модель авто» (Контакти / search); service dialogs: «Авто» / «Яке авто шукаєте». */
  car?: string
  /** «Що шукаєте» (Контакти / search). */
  what?: string
  /** The search query the empty-result form was shown for. */
  query?: string
  /** Service dialogs: the multi-line field, line breaks kept. */
  comment?: string
  /** «Бюджет» (car-order). */
  budget?: string
  /** Product id when the lead is about a product page. */
  productId?: number
  /** Vacancy form: the vacancy's slug — the server resolves its title. */
  vacancy?: string
  /** Path of the page the form was sent from (for the manager email). */
  page?: string
  /** Bot trap — a hidden field people never fill. */
  website?: string
  /** «Запитати про деталь»: ids from `POST /api/lead-photo` (≤ 3). */
  photos?: number[]
  /** The form session token the photos were uploaded with. */
  photoToken?: string
}

export type ValidLead = {
  form: LeadForm
  type: LeadType
  phone: string
  name?: string
  car?: string
  what?: string
  query?: string
  comment?: string
  budget?: string
  productId?: number
  vacancy?: string
  page?: string
  /** Requested photo ids + their session token (attach rules — ./photos). */
  photos?: number[]
  photoToken?: string
}

export type LeadInvalid =
  'form' | 'phone' | 'what' | 'car' | 'name' | 'vacancy' | 'too_long' | 'photos'

/** Slug shape (the shared `slugify` output): latin, digits, hyphens. */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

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
 * Multi-line text field: line breaks kept (CRLF → LF), spaces inside a line
 * collapsed, edge blank lines dropped, runs of blank lines cut to one;
 * '' → undefined; over cap → false.
 */
function textBlock(v: unknown, cap: number): string | undefined | false {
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
  const comment = textBlock(raw.comment, LEAD_LIMITS.comment)
  const budget = text(raw.budget, LEAD_LIMITS.budget)
  if ([name, car, what, query, page, comment, budget].includes(false)) {
    return { ok: false, error: 'too_long' }
  }

  if (type === 'ask-about-part' && !what) return { ok: false, error: 'what' }
  if (CAR_REQUIRED.includes(form) && !car) return { ok: false, error: 'car' }

  // Vacancy reply: name is required (as on the form) and the vacancy slug must be
  // a slug — free text never reaches the message through it.
  let vacancy: string | undefined
  if (type === 'vacancy') {
    if (!name) return { ok: false, error: 'name' }
    const v = typeof raw.vacancy === 'string' ? raw.vacancy.trim() : ''
    if (!v || v.length > LEAD_LIMITS.vacancy || !SLUG_RE.test(v)) {
      return { ok: false, error: 'vacancy' }
    }
    vacancy = v
  }

  // Photos — only on the ask-about-part forms: up to 3 positive ids and a UUID token.
  let photos: number[] | undefined
  let photoToken: string | undefined
  if (raw.photos != null) {
    const ids = raw.photos
    if (
      type !== 'ask-about-part' ||
      !Array.isArray(ids) ||
      ids.length > LEAD_PHOTO_MAX ||
      !ids.every((n) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0) ||
      !isPhotoToken(raw.photoToken)
    ) {
      return { ok: false, error: 'photos' }
    }
    if (ids.length) {
      photos = [...new Set(ids as number[])]
      photoToken = raw.photoToken
    }
  }

  const productId =
    typeof raw.productId === 'number' && Number.isSafeInteger(raw.productId) && raw.productId > 0
      ? raw.productId
      : undefined

  const lead: ValidLead = { form, type, phone }
  if (name) lead.name = name
  if (car) lead.car = car
  if (what) lead.what = what
  if (query) lead.query = query
  if (comment) lead.comment = comment
  if (budget) lead.budget = budget
  if (vacancy) lead.vacancy = vacancy
  if (page && page.startsWith('/')) lead.page = page
  if (productId) lead.productId = productId
  if (photos && photoToken) {
    lead.photos = photos
    lead.photoToken = photoToken
  }
  return { ok: true, lead }
}

/**
 * The lead's `message` (uk): the form's free-text fields, one per line; a
 * service dialog leads with «Послуга: …», a vacancy reply with «Вакансія: …»
 * (`vacancyTitle` — the title the server looked up; the slug when not found)
 * and its «Розкажіть про себе» as «Про себе: …».
 */
/**
 * The «Вакансія: …» line of a vacancy reply — the message's first line, and the
 * repeat key: the same phone replying to the same vacancy is one lead.
 */
export function vacancyLine(slug: string, title?: string): string {
  return `Вакансія: ${title || slug}`
}

export function buildLeadMessage(lead: ValidLead, vacancyTitle?: string): string | undefined {
  const isVacancy = lead.type === 'vacancy'
  const lines = [
    isServiceForm(lead.form) ? `Послуга: ${SERVICE_FORMS[lead.form]}` : '',
    isVacancy && lead.vacancy ? vacancyLine(lead.vacancy, vacancyTitle) : '',
    lead.car ? `Авто: ${lead.car}` : '',
    lead.what ? `Що шукає: ${lead.what}` : '',
    lead.query && lead.query !== lead.what ? `Пошуковий запит: ${lead.query}` : '',
    lead.comment ? `${isVacancy ? 'Про себе' : 'Коментар'}: ${lead.comment}` : '',
    lead.budget ? `Бюджет: ${lead.budget}` : '',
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

/**
 * Same phone + same type inside this window = the same lead (no second record).
 * A vacancy reply also needs the same vacancy: replies to two vacancies are two leads.
 */
export const LEAD_DEDUPE_WINDOW_MS = 10 * 60_000

/** Leads per client address in the window (same in-memory limiter as orders). */
export const LEAD_RATE_LIMIT = 5
export const LEAD_RATE_WINDOW_MS = 10 * 60_000
