/**
 * `pnpm apply:client-1612` — the site content changes from the client's answers
 * of 16.12 (docs/stages/STAGE_CLIENT_BRIEF_1612_PROMPT.md): phones, messengers,
 * email, the schedule of «Запоріжжя» and the texts that carry it, who pays the
 * return delivery. Pure planning, as `client-1412/apply.ts`: each function takes
 * what is in the base and returns plan lines and, when something changes, the
 * new data. The script (`scripts/apply-client-1612.ts`) reads, prints the plan
 * and, with `--write`, writes.
 *
 * Every change is point-wise: it looks for the previous value (the seed's /
 * `scripts/seed/legal` before this change) and replaces only it. Already new →
 * nothing to do; neither (edited by hand) → skipped with a line. A repeated run
 * changes nothing. The new values are the seed's (a test keeps them in step).
 */
import { lexicalText, type PlanLine } from '@/lib/client-1412/apply'
import { DEFAULT_SCHEDULE_LINE, parseTime } from '@/lib/hours'

export type { PlanLine } from '@/lib/client-1412/apply'

type Row = Record<string, unknown> & { id?: string | null }
export type LayoutBlock = Row & { blockType: string }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : [])
const clone = <T>(v: T): T => structuredClone(v)
const unset = (v: string) => v === '' || v === '#'
const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n)}…` : s)

// ------------------------------------------------------------------ values

/**
 * The schedule in one line, as the site prints it (src/lib/schedule.ts): hours
 * without «:00», a group never breaks inside (U+00A0, U+2060 — owner 16.12).
 * `before` — the seed's old texts and the first version of this command.
 */
export const SCHEDULE_TEXT = {
  before: ['Пн–Пт 9:00–18:00, Сб 9:00–15:00', 'Пн–Сб 9:00–17:00', 'Пн–Сб 9:00–18:00'],
  after: DEFAULT_SCHEDULE_LINE,
} as const

export const PHONES = ['+380 96 640 13 57', '+380 98 640 13 57', '+380 73 640 13 57'] as const

export const SETTINGS_1612 = {
  telegram: { before: ['https://t.me/dlsauto'], after: 'https://t.me/+380966401357' },
  viber: {
    before: ['viber://chat?number=%2B380986401357'],
    after: 'viber://chat?number=%2B380966401357',
  },
  email: { before: ['info@dlsauto.com.ua'], after: 'dlsrozborka@gmail.com' },
} as const

/** «Запоріжжя»: Пн–Пт 9:00–18:00, Сб 9:00–15:00 (client 16.12). */
export const ZP_SCHEDULE = {
  name: 'Запоріжжя',
  before: [{ days: ['1', '2', '3', '4', '5', '6'], opens: '9:00', closes: '17:00' }],
  after: [
    { days: ['1', '2', '3', '4', '5'], opens: '9:00', closes: '18:00' },
    { days: ['6'], opens: '9:00', closes: '15:00' },
  ],
} as const

export const HOME_FAQ_PICKUP = 'Чи можна забрати самовивозом і подивитися деталь перед покупкою?'
/** «Переваги» → «Відправка», the short chip (owner 16.12: days only). */
export const BENEFIT_SHIP_TAG = {
  label: 'Відправка',
  before: 'Пн–Сб 9–18',
  after: 'Пн–Сб',
} as const

/**
 * Legal pages: the text of scripts/seed/legal/*.md before → after this change.
 * The `after` is in the .md files now; `before` — what they held before (each
 * earlier version; the first that is found in the base is replaced).
 */
export const LEGAL_EDITS = [
  {
    slug: 'delivery',
    what: '«Самовивіз»: графік',
    before: [
      'м. Запоріжжя, Південне шосе, 64. Пн–Сб, 9:00–17:00.',
      'м. Запоріжжя, Південне шосе, 64. Пн–Пт 9:00–18:00, Сб 9:00–15:00.',
    ],
    after: `м. Запоріжжя, Південне шосе, 64. ${DEFAULT_SCHEDULE_LINE}.`,
  },
  {
    slug: 'warranty',
    what: '«Хто оплачує доставку при поверненні»',
    before: [
      '- Деталь несправна або не відповідає опису — доставку в обидва боки оплачуємо ми.\n- Деталь справна, але не підійшла — доставку оплачує покупець.',
    ],
    // The client's words, verbatim (16.12).
    after:
      'Якщо деталь не підійшла — доставку оплачує покупець. Якщо деталь з браком або ми надіслали не ту — оплачуємо ми.',
  },
] as const

// ------------------------------------------------------------------ helpers

/** Replace an old schedule substring with the new one. */
function scheduleIn(area: string, what: string, cur: string): { line: PlanLine; next?: string } {
  if (cur.includes(SCHEDULE_TEXT.after))
    return { line: { area, status: 'done', text: `${what}: already «${SCHEDULE_TEXT.after}»` } }
  const old = SCHEDULE_TEXT.before.find((b) => cur.includes(b))
  if (old)
    return {
      line: { area, status: 'change', text: `${what}: «${old}» → «${SCHEDULE_TEXT.after}»` },
      next: cur.replace(old, SCHEDULE_TEXT.after),
    }
  return {
    line: {
      area,
      status: 'skipped',
      text: `${what}: previous schedule not found («${short(cur)}») — left as is`,
    },
  }
}

/** Previous / unset → new; new → done; else skipped. */
function link(
  area: string,
  what: string,
  cur: string,
  before: readonly string[],
  after: string,
  { unsetIsPrevious = true } = {},
): { line: PlanLine; change: boolean } {
  if (cur === after)
    return { line: { area, status: 'done', text: `${what}: already ${after}` }, change: false }
  if ((unsetIsPrevious && unset(cur)) || before.includes(cur))
    return {
      line: { area, status: 'change', text: `${what}: «${cur || 'empty'}» → ${after}` },
      change: true,
    }
  return {
    line: { area, status: 'skipped', text: `${what}: «${cur}» set by hand — left as is` },
    change: false,
  }
}

/** The national part of a Ukrainian number: «096…», «+380 96…» → «96…». */
const digits = (s: string) => s.replace(/\D/g, '').slice(-9)

// ------------------------------------------------------------------ settings

export type SettingsDoc = {
  phones?: { id?: string | null; number?: string | null }[] | null
  email?: string | null
  messengers?: { telegram?: string | null; viber?: string | null } | null
  channelNotes?: { telegram?: string | null; viber?: string | null; phone?: string | null } | null
}

export type SettingsData = {
  phones?: { number: string }[]
  email?: string
  messengers?: { telegram?: string | null; viber?: string | null }
}

/**
 * Phones (three, 096 first), messengers on 096, email. `notifyEmail` is not
 * touched (owner 16.12: manager notices go to Telegram only), nor `socials.*`.
 */
export function planSettings(doc: SettingsDoc): { lines: PlanLine[]; data: SettingsData | null } {
  const area = 'Налаштування'
  const lines: PlanLine[] = []
  const data: SettingsData = {}

  const cur = (doc.phones ?? []).map((p) => str(p.number).trim())
  if (cur.length === PHONES.length && cur.every((n, i) => digits(n) === digits(PHONES[i])))
    lines.push({ area, status: 'done', text: `phones: already ${cur.join(', ')} (096 first)` })
  else {
    data.phones = PHONES.map((number) => ({ number }))
    lines.push({
      area,
      status: 'change',
      text: `phones: «${cur.join(', ') || 'empty'}» → ${PHONES.join(', ')}`,
    })
  }

  const m = doc.messengers ?? {}
  const messengers = { telegram: m.telegram ?? null, viber: m.viber ?? null }
  let mChanged = false
  for (const key of ['telegram', 'viber'] as const) {
    const { before, after } = SETTINGS_1612[key]
    const r = link(
      area,
      `«Месенджери» → ${key === 'telegram' ? 'Telegram' : 'Viber'}`,
      str(m[key]).trim(),
      before,
      after,
    )
    lines.push(r.line)
    if (r.change) {
      messengers[key] = after
      mChanged = true
    }
  }
  if (mChanged) data.messengers = messengers

  const e = link(
    area,
    'email',
    str(doc.email).trim(),
    SETTINGS_1612.email.before,
    SETTINGS_1612.email.after,
  )
  lines.push(e.line)
  if (e.change) data.email = SETTINGS_1612.email.after

  return { lines, data: Object.keys(data).length ? data : null }
}

/**
 * «Контакти» → the phone channel caption (`channelNotes.phone`, localized). Each
 * locale is planned on its own value (no fallback): ru only where set.
 */
export function planChannelNote(
  locale: 'uk' | 'ru',
  phone: string | null | undefined,
): { line: PlanLine | null; next?: string } {
  const area = `Налаштування (${locale})`
  const cur = str(phone)
  if (!cur.trim())
    return locale === 'ru'
      ? { line: null }
      : {
          line: {
            area,
            status: 'done',
            text: '«Контакти» phone caption: empty — the code default is new',
          },
        }
  const r = scheduleIn(area, '«Контакти» phone caption', cur)
  return { line: r.line, next: r.next }
}

// ------------------------------------------------------------------ pickup point

export type PickupDoc = {
  id: number
  schedule?:
    | {
        days?: readonly (string | number)[] | null
        opens?: string | null
        closes?: string | null
      }[]
    | null
}

type SchedRow = { days: readonly string[]; opens: string; closes: string }

const sameRows = (a: PickupDoc['schedule'], b: readonly SchedRow[]) => {
  const norm = (
    rs: readonly {
      days?: readonly (string | number)[] | null
      opens?: string | null
      closes?: string | null
    }[],
  ) =>
    JSON.stringify(
      rs
        .map((r) => [
          [...(r.days ?? [])].map(String).sort(),
          parseTime(r.opens),
          parseTime(r.closes),
        ])
        .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))),
    )
  return norm(a ?? []) === norm(b)
}

export function planPickupSchedule(doc: PickupDoc | null): {
  line: PlanLine
  schedule: SchedRow[] | null
} {
  const area = `Пункт «${ZP_SCHEDULE.name}»`
  if (!doc)
    return { line: { area, status: 'skipped', text: 'pickup point not found' }, schedule: null }
  if (sameRows(doc.schedule, ZP_SCHEDULE.after))
    return {
      line: { area, status: 'done', text: `schedule: already ${SCHEDULE_TEXT.after}` },
      schedule: null,
    }
  if (sameRows(doc.schedule, ZP_SCHEDULE.before) || !(doc.schedule ?? []).length)
    return {
      line: {
        area,
        status: 'change',
        text: `schedule: «${(doc.schedule ?? []).length ? 'Пн–Сб 9:00–17:00' : 'empty'}» → «${SCHEDULE_TEXT.after}» (two rows)`,
      },
      schedule: ZP_SCHEDULE.after.map((r) => ({ ...r, days: [...r.days] })),
    }
  return {
    line: { area, status: 'skipped', text: 'schedule: set by hand — left as is' },
    schedule: null,
  }
}

// ------------------------------------------------------------------ pages

/**
 * «Головна»: the FAQ pickup answer and the «Відправка» chip; «Про компанію»:
 * the «Зв’яжіться з нами» address line. Row and block ids are kept, so other
 * locales' texts stay. Returns the new layout or null.
 */
export function planPageLayout(
  slug: 'home' | 'about',
  current: LayoutBlock[],
): { lines: PlanLine[]; layout: LayoutBlock[] | null } {
  const area = slug === 'home' ? '«Головна»' : '«Про компанію»'
  const layout = clone(current)
  const lines: PlanLine[] = []

  if (slug === 'home') {
    const faq = layout
      .filter((b) => b.blockType === 'faq')
      .flatMap((b) => rows(b.items))
      .find((i) => str(i.question) === HOME_FAQ_PICKUP)
    if (!faq)
      lines.push({
        area,
        status: 'skipped',
        text: `FAQ: no «${short(HOME_FAQ_PICKUP, 40)}» — left as is`,
      })
    else {
      const r = scheduleIn(area, 'FAQ pickup answer', str(faq.answer))
      if (r.next) faq.answer = r.next
      lines.push(r.line)
    }

    const card = layout
      .filter((b) => b.blockType === 'benefits')
      .flatMap((b) => rows(b.items))
      .find((i) => str(i.label) === BENEFIT_SHIP_TAG.label)
    if (!card)
      lines.push({ area, status: 'skipped', text: '«Переваги»: no «Відправка» card — left as is' })
    else {
      const cur = str(card.tag)
      if (cur === BENEFIT_SHIP_TAG.after)
        lines.push({ area, status: 'done', text: `«Переваги» «Відправка» chip: already «${cur}»` })
      else if (cur === BENEFIT_SHIP_TAG.before) {
        card.tag = BENEFIT_SHIP_TAG.after
        lines.push({
          area,
          status: 'change',
          text: `«Переваги» «Відправка» chip: «${cur}» → «${BENEFIT_SHIP_TAG.after}»`,
        })
      } else
        lines.push({
          area,
          status: 'skipped',
          text: `«Переваги» «Відправка» chip: «${cur}» set by hand — left as is`,
        })
    }
  } else {
    const ctas = layout.filter((b) => b.blockType === 'ctaText')
    if (!ctas.length)
      lines.push({ area, status: 'skipped', text: '«Зв’яжіться з нами»: no block — left as is' })
    for (const b of ctas) {
      const r = scheduleIn(area, '«Зв’яжіться з нами» address', str(b.address))
      if (r.next) b.address = r.next
      lines.push(r.line)
    }
  }
  return { lines, layout: lines.some((l) => l.status === 'change') ? layout : null }
}

// ------------------------------------------------------------------ legal pages

type LexNode = { type?: string; children?: unknown; [k: string]: unknown }
type LexDoc = { root: LexNode & { children: LexNode[] } }

const nodeText = (n: LexNode) => lexicalText({ root: { children: [n] } })
const children = (doc: unknown): LexNode[] => {
  const c = (doc as LexDoc | null)?.root?.children
  return Array.isArray(c) ? c : []
}

/** The top-level nodes that differ between two parsed versions of one text. */
function changedSegment(before: LexNode[], after: LexNode[]) {
  let i = 0
  while (i < before.length && i < after.length && nodeText(before[i]) === nodeText(after[i])) i++
  let j = 0
  while (
    j < before.length - i &&
    j < after.length - i &&
    nodeText(before[before.length - 1 - j]) === nodeText(after[after.length - 1 - j])
  )
    j++
  return { old: before.slice(i, before.length - j), neu: after.slice(i, after.length - j) }
}

function findRun(nodes: LexNode[], run: LexNode[]): number {
  if (!run.length) return -1
  const want = run.map(nodeText)
  for (let k = 0; k + want.length <= nodes.length; k++)
    if (want.every((t, x) => nodeText(nodes[k + x]) === t)) return k
  return -1
}

/**
 * One legal page: find the changed part of the text (top-level nodes of the
 * parsed `.md` before → after) in the stored text and replace only it. The rest
 * of the stored text is not touched, whatever it holds.
 */
export function planLegalEdit(
  area: string,
  what: string,
  stored: unknown | null,
  before: unknown,
  after: unknown,
): { line: PlanLine; content: LexDoc | null } {
  if (stored == null)
    return {
      line: {
        area,
        status: 'skipped',
        text: 'page not found — `pnpm seed:legal --write` creates it',
      },
      content: null,
    }
  const { old, neu } = changedSegment(children(before), children(after))
  const nodes = children(stored)
  if (findRun(nodes, neu) >= 0 && findRun(nodes, old) < 0)
    return { line: { area, status: 'done', text: `${what}: already new` }, content: null }
  const at = findRun(nodes, old)
  if (at < 0)
    return {
      line: { area, status: 'skipped', text: `${what}: previous text not found — left as is` },
      content: null,
    }
  const doc = clone(stored) as LexDoc
  doc.root.children.splice(at, old.length, ...clone(neu))
  return {
    line: {
      area,
      status: 'change',
      text: `${what}: «${short(old.map(nodeText).join(' '), 50)}» → «${short(neu.map(nodeText).join(' '), 50)}»`,
    },
    content: doc,
  }
}

/**
 * How the stored text differs from the `.md` besides this change: paragraphs
 * only in the base, only in the file. Shown, never fixed (owner 16.12).
 */
export function legalDrift(stored: unknown, md: unknown): { onlyBase: string[]; onlyMd: string[] } {
  const a = children(stored).map(nodeText)
  const b = children(md).map(nodeText)
  const inB = new Set(b)
  const inA = new Set(a)
  return { onlyBase: a.filter((t) => !inB.has(t)), onlyMd: b.filter((t) => !inA.has(t)) }
}
