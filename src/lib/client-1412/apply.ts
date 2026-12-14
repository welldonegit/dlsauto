/**
 * `pnpm apply:client-1412` — the site content changes from the client's answers
 * of 14.12 (owner 14.12: applied on stage by a command, not by hand in the
 * admin; docs/stages/STAGE_CLIENT_BRIEF_1412_APPLY_PROMPT.md). Pure planning:
 * each function takes what is in the base, returns the plan lines and, when
 * something changes, the new data. The script (`scripts/apply-client-1412.ts`)
 * reads, prints the plan and, with `--write`, writes.
 *
 * Every change is point-wise: it looks for the previous value (the seed's,
 * before af76ee0 / ac5205d) and replaces it. Already the new value → nothing to
 * do; neither previous nor new (the owner edited it) → skipped, with a plan
 * line. Nothing else of the document is touched, so a repeated run changes
 * nothing. The new values are the seed's after the same commits (a test keeps
 * them in step with scripts/seed.ts and scripts/seed/*).
 */

export type PlanStatus = 'change' | 'done' | 'skipped'
export type PlanLine = { area: string; status: PlanStatus; text: string }

type Row = Record<string, unknown> & { id?: string | null }
export type LayoutBlock = Row & { blockType: string }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : [])
const clone = <T>(v: T): T => structuredClone(v)

// ------------------------------------------------------------------ values

export const CAR_ORDER = 'car-order'

/** «Головна» → hero, the warranty tile. */
export const HERO_TILE = { caption: 'гарантії', before: 'до 60 днів', after: '14 днів' } as const

/** «Головна» → «Часті питання», the warranty question. */
export const FAQ_WARRANTY = {
  question: 'Яка гарантія на б/в запчастини?',
  before:
    'Залежить від категорії: на більшість деталей — 14 днів на перевірку, на двигуни, КПП та агрегати — 30 днів, на відновлені запчастини — до 60 днів. Поверненню не підлягають частини кузова, що ріжуться під замовлення (чверті, частини бамперів тощо) — це вказано в картці такого товару.',
  after:
    'На всі деталі — 14 днів гарантії. Обміняти або повернути деталь можна протягом 14 днів з дня отримання. Поверненню не підлягають частини кузова, що ріжуться під замовлення (чверті, частини бамперів тощо) — це вказано в картці такого товару.',
} as const

type BenefitCard = { badge: string; value: string; pairs: [string, string][] }

/** «Головна» → «Переваги», the «Гарантія» card. */
export const BENEFIT_WARRANTY: { label: string; before: BenefitCard; after: BenefitCard } = {
  label: 'Гарантія',
  before: {
    badge: 'до 60 днів',
    value: '14 / 30 / 60',
    pairs: [
      ['Більшість деталей', '14 днів'],
      ['Двигуни, КПП', '30 днів'],
      ['Відновлені', '60 днів'],
    ],
  },
  after: {
    badge: 'на всі деталі',
    value: '14 днів',
    pairs: [
      ['Гарантія', '14 днів'],
      ['Обмін', '14 днів'],
      ['Повернення', '14 днів'],
    ],
  },
}

/** Vacancy «Автослюсар» (ac5205d). */
export const VACANCY_SLYUSAR = {
  slug: 'avtoslyusar',
  salary: { before: 'за домовленістю', after: 'Відсоток від виконаних робіт' },
  offerSection: 'Що пропонуємо',
  offerLine: {
    before: 'оплата за домовленістю, вчасно;',
    after: 'оплата — відсоток від виконаних робіт, вчасно;',
  },
} as const

/** Settings: the client's links and the seed's email (not the client's). */
export const SETTINGS_1412 = {
  telegram: { before: ['https://t.me/dlsauto'], after: 'https://t.me/dlsautozp' },
  tiktok: { before: [] as string[], after: 'https://www.tiktok.com/@dlsautorazborka' },
  seedEmail: 'info@dlsauto.com.ua',
} as const

// ------------------------------------------------------------------ pages

/**
 * Point change of one value: previous → new, already new → done, else skipped.
 * Returns the line and whether to write.
 */
function point(area: string, what: string, cur: string, before: string, after: string): PlanLine {
  if (cur === after) return { area, status: 'done', text: `${what}: already «${after}»` }
  if (cur === before) return { area, status: 'change', text: `${what}: «${before}» → «${after}»` }
  return {
    area,
    status: 'skipped',
    text: `${what}: previous value not found («${cur}») — left as is`,
  }
}

/** (а) Drop the «Гарячі пропозиції» banners and «Що ще ми робимо» cards that open «Пригін авто». */
function dropCarOrder(area: string, layout: LayoutBlock[]): PlanLine[] {
  const lines: PlanLine[] = []
  let banners = 0
  let cards = 0
  for (const b of layout) {
    const key =
      b.blockType === 'hotOffers' ? 'items' : b.blockType === 'whatElseWeDo' ? 'cards' : ''
    if (!key) continue
    const list = rows(b[key])
    const keep = list.filter((r) => r.openDialog !== CAR_ORDER)
    for (const r of list.filter((x) => x.openDialog === CAR_ORDER)) {
      const kind = key === 'items' ? '«Гарячі пропозиції» banner' : '«Що ще ми робимо» card'
      lines.push({
        area,
        status: 'change',
        text: `remove ${kind} «${str(r.title)}» (opens «Пригін авто»)`,
      })
    }
    if (keep.length !== list.length) {
      if (key === 'items') banners += list.length - keep.length
      else cards += list.length - keep.length
      b[key] = keep
    }
  }
  if (!banners && !cards)
    lines.push({ area, status: 'done', text: 'no banner or card opens «Пригін авто»' })
  return lines
}

function homeWarranty(area: string, layout: LayoutBlock[]): PlanLine[] {
  const lines: PlanLine[] = []

  // Hero tile «… гарантії».
  const tiles = layout.filter((b) => b.blockType === 'hero').flatMap((b) => rows(b.tiles))
  const tile = tiles.find((t) => str(t.caption) === HERO_TILE.caption)
  if (!tile) {
    lines.push({ area, status: 'skipped', text: 'hero: no «гарантії» tile — left as is' })
  } else {
    const l = point(
      area,
      'hero tile «гарантії»',
      str(tile.value),
      HERO_TILE.before,
      HERO_TILE.after,
    )
    if (l.status === 'change') tile.value = HERO_TILE.after
    lines.push(l)
  }

  // FAQ answer.
  const faq = layout
    .filter((b) => b.blockType === 'faq')
    .flatMap((b) => rows(b.items))
    .find((i) => str(i.question) === FAQ_WARRANTY.question)
  if (!faq) {
    lines.push({ area, status: 'skipped', text: `FAQ: no «${FAQ_WARRANTY.question}» — left as is` })
  } else {
    const l = point(
      area,
      'FAQ warranty answer',
      str(faq.answer),
      FAQ_WARRANTY.before,
      FAQ_WARRANTY.after,
    )
    if (l.status === 'change') faq.answer = FAQ_WARRANTY.after
    // Long texts: say which, not the whole text.
    lines.push({ ...l, text: l.text.replace(/«[^»]{60,}»/g, (m) => `${m.slice(0, 40)}…»`) })
  }

  // «Переваги» → «Гарантія» card: badge, value and the three pairs together.
  const card = layout
    .filter((b) => b.blockType === 'benefits')
    .flatMap((b) => rows(b.items))
    .find((i) => str(i.label) === BENEFIT_WARRANTY.label)
  if (!card) {
    lines.push({ area, status: 'skipped', text: '«Переваги»: no «Гарантія» card — left as is' })
  } else {
    const pairs = rows(card.pairs)
    const is = (c: BenefitCard) =>
      str(card.badge) === c.badge &&
      str(card.value) === c.value &&
      pairs.length === c.pairs.length &&
      pairs.every((p, i) => str(p.k) === c.pairs[i][0] && str(p.v) === c.pairs[i][1])
    if (is(BENEFIT_WARRANTY.after)) {
      lines.push({ area, status: 'done', text: '«Переваги» «Гарантія» card: already 14 days' })
    } else if (is(BENEFIT_WARRANTY.before)) {
      const a = BENEFIT_WARRANTY.after
      card.badge = a.badge
      card.value = a.value
      // Same rows (ids kept), new k/v.
      pairs.forEach((p, i) => {
        p.k = a.pairs[i][0]
        p.v = a.pairs[i][1]
      })
      lines.push({
        area,
        status: 'change',
        text: `«Переваги» «Гарантія» card: «${BENEFIT_WARRANTY.before.value}» → «${a.value}», badge and pairs`,
      })
    } else {
      lines.push({
        area,
        status: 'skipped',
        text: '«Переваги» «Гарантія» card: previous values not found — left as is',
      })
    }
  }
  return lines
}

/**
 * (е) «Про компанію»: «Команда і цех» (`team`) stays in the admin in its place,
 * empty — the client adds the photo and people later (owner 14.12). The site
 * does not render a block with neither a wide photo nor people (TeamBlock).
 * Block on the page → clear `lead` and `members` (heading and caption kept,
 * media stay in the library). No block (the first run of this command removed
 * it on stage) → insert the seed's empty one between its seed neighbours; those
 * not found side by side → not inserted, a «!» line.
 */
export const TEAM_BLOCK = {
  blockType: 'team',
  heading: 'Хто розбирає ваше авто',
  leadCaption: 'Запоріжжя, Південне шосе',
  /** The seed's neighbours on «Про компанію»: the block goes between them. */
  after: 'whatElseWeDo',
  before: 'reviewsBlock',
} as const

const hasId = (v: unknown): boolean => v !== null && v !== undefined && v !== ''

function emptyTeam(
  area: string,
  layout: LayoutBlock[],
): { layout: LayoutBlock[]; lines: PlanLine[] } {
  const team = layout.filter((b) => b.blockType === TEAM_BLOCK.blockType)
  if (team.length) {
    const lines = team.map((b): PlanLine => {
      const people = rows(b.members).length
      if (!hasId(b.lead) && !people)
        return { area, status: 'done', text: '«Команда і цех»: already in place and empty' }
      b.lead = null
      b.members = []
      return {
        area,
        status: 'change',
        text: `«Команда і цех»: clear the wide photo and ${people} people (heading and texts kept, media kept)`,
      }
    })
    return { layout, lines }
  }
  const i = layout.findIndex((b) => b.blockType === TEAM_BLOCK.after)
  if (i < 0 || layout[i + 1]?.blockType !== TEAM_BLOCK.before)
    return {
      layout,
      lines: [
        {
          area,
          status: 'skipped',
          text: `«Команда і цех»: no block, and «${TEAM_BLOCK.after}» → «${TEAM_BLOCK.before}» not found side by side — not inserted`,
        },
      ],
    }
  const block: LayoutBlock = {
    blockType: TEAM_BLOCK.blockType,
    heading: TEAM_BLOCK.heading,
    leadCaption: TEAM_BLOCK.leadCaption,
    members: [],
  }
  return {
    layout: [...layout.slice(0, i + 1), block, ...layout.slice(i + 1)],
    lines: [
      {
        area,
        status: 'change',
        text: `«Команда і цех»: insert the empty block between «${TEAM_BLOCK.after}» and «${TEAM_BLOCK.before}»`,
      },
    ],
  }
}

/**
 * «Головна» (`home`): (а) + (б); «Про компанію» (`about`): (а) + (е). Returns
 * the new layout (row and block ids kept, so ru texts stay) or null when
 * nothing changes.
 */
export function planPageLayout(
  slug: 'home' | 'about',
  current: LayoutBlock[],
): { lines: PlanLine[]; layout: LayoutBlock[] | null } {
  const area = slug === 'home' ? '«Головна»' : '«Про компанію»'
  let layout = clone(current)
  const lines = dropCarOrder(area, layout)
  if (slug === 'home') lines.push(...homeWarranty(area, layout))
  else {
    const t = emptyTeam(area, layout)
    layout = t.layout
    lines.push(...t.lines)
  }
  return { lines, layout: lines.some((l) => l.status === 'change') ? layout : null }
}

// ------------------------------------------------------------------ warranty page

type LexNode = { type?: string; text?: unknown; children?: unknown }

/** The text of a Lexical document: text nodes in order, a line per block node. */
export function lexicalText(doc: unknown): string {
  const out: string[] = []
  const walk = (n: LexNode, depth: number) => {
    if (typeof n.text === 'string') out.push(n.text)
    for (const c of Array.isArray(n.children) ? (n.children as LexNode[]) : []) walk(c, depth + 1)
    if (depth > 0 && Array.isArray(n.children)) out.push('\n')
  }
  const root = (doc as { root?: LexNode } | null)?.root
  if (root) walk(root, 0)
  return out.join('').replace(/\n+/g, '\n').trim()
}

/**
 * (в) «Гарантія та повернення»: overwrite with the new text only when the page
 * holds the previous seed text (compared as text). Other legal pages are not
 * touched.
 */
export function planWarrantyPage(
  stored: unknown | null,
  before: unknown,
  after: unknown,
): PlanLine {
  const area = '«Гарантія та повернення»'
  if (stored == null)
    return {
      area,
      status: 'skipped',
      text: 'page /warranty not found — `pnpm seed:legal --write` creates it',
    }
  const cur = lexicalText(stored)
  if (cur === lexicalText(after)) return { area, status: 'done', text: 'text: already 14 days' }
  if (cur === lexicalText(before))
    return {
      area,
      status: 'change',
      text: 'text: «14 / 30 / до 60 днів» → «на всі деталі 14 днів», «обміняти або повернути»',
    }
  return { area, status: 'skipped', text: 'text differs from the previous seed text — left as is' }
}

// ------------------------------------------------------------------ vacancy

export type VacancyDoc = {
  salary?: string | null
  sections?: { id?: string | null; title?: string | null; items?: string | null }[] | null
}

/** (г) «Автослюсар»: «Зарплата» and the pay line of «Що пропонуємо». */
export function planVacancy(doc: VacancyDoc | null): {
  lines: PlanLine[]
  data: { salary?: string; sections?: VacancyDoc['sections'] } | null
} {
  const area = 'Вакансія «Автослюсар»'
  if (!doc) return { lines: [{ area, status: 'skipped', text: 'vacancy not found' }], data: null }
  const v = VACANCY_SLYUSAR
  const data: { salary?: string; sections?: VacancyDoc['sections'] } = {}
  const lines: PlanLine[] = []

  const s = point(area, '«Зарплата»', str(doc.salary), v.salary.before, v.salary.after)
  if (s.status === 'change') data.salary = v.salary.after
  lines.push(s)

  const sections = clone(doc.sections ?? [])
  const sec = sections.find((x) => x.title === v.offerSection)
  const items = (sec?.items ?? '').split('\n')
  const at = items.indexOf(v.offerLine.before)
  if (sec && items.includes(v.offerLine.after)) {
    lines.push({ area, status: 'done', text: `«${v.offerSection}»: pay line already new` })
  } else if (sec && at >= 0) {
    items[at] = v.offerLine.after
    sec.items = items.join('\n')
    data.sections = sections
    lines.push({
      area,
      status: 'change',
      text: `«${v.offerSection}»: «${v.offerLine.before}» → «${v.offerLine.after}»`,
    })
  } else {
    lines.push({
      area,
      status: 'skipped',
      text: `«${v.offerSection}»: previous pay line not found — left as is`,
    })
  }
  return { lines, data: Object.keys(data).length ? data : null }
}

// ------------------------------------------------------------------ settings

export type SettingsDoc = {
  email?: string | null
  socials?: Record<string, string | null | undefined> | null
}

const unset = (v: string) => v === '' || v === '#'

/** (д) «Соцмережі» → TikTok / Telegram; email cleared if it is the seed's. */
export function planSettings(doc: SettingsDoc): {
  lines: PlanLine[]
  data: { email?: null; socials?: Record<string, string | null | undefined> } | null
} {
  const area = 'Налаштування'
  const lines: PlanLine[] = []
  const socials = { ...(doc.socials ?? {}) }
  let socialsChanged = false
  for (const key of ['tiktok', 'telegram'] as const) {
    const { before, after } = SETTINGS_1412[key]
    const cur = str(socials[key]).trim()
    const what = `«Соцмережі» → ${key === 'tiktok' ? 'TikTok' : 'Telegram'}`
    if (cur === after) lines.push({ area, status: 'done', text: `${what}: already ${after}` })
    else if (unset(cur) || (before as readonly string[]).includes(cur)) {
      socials[key] = after
      socialsChanged = true
      lines.push({ area, status: 'change', text: `${what}: «${cur}» → ${after}` })
    } else
      lines.push({ area, status: 'skipped', text: `${what}: «${cur}» set by hand — left as is` })
  }
  const email = str(doc.email).trim()
  let clearEmail = false
  if (email === SETTINGS_1412.seedEmail) {
    clearEmail = true
    lines.push({ area, status: 'change', text: `email: «${email}» (seed's) → empty` })
  } else if (!email) lines.push({ area, status: 'done', text: 'email: already empty' })
  else
    lines.push({
      area,
      status: 'skipped',
      text: `email: «${email}» is not the seed's — left as is`,
    })

  const data: { email?: null; socials?: Record<string, string | null | undefined> } = {}
  if (socialsChanged) data.socials = socials
  if (clearEmail) data.email = null
  return { lines, data: Object.keys(data).length ? data : null }
}

// ------------------------------------------------------------------ reviews

export type ReviewDoc = {
  id: number
  author?: string | null
  text?: string | null
  phone?: string | null
  published?: boolean | null
}

/**
 * (ж) Unpublish the reviews the seed wrote: same author and text as a seed
 * review and no phone (the site form keeps the phone; any review that is not
 * the seed's is left alone). Never deletes.
 */
export function planReviews(
  docs: ReviewDoc[],
  seed: readonly { author: string; text: string }[],
): { lines: PlanLine[]; unpublish: number[] } {
  const area = 'Відгуки'
  const key = (a: string, t: string) => `${a.trim()}\u0000${t.trim()}`
  const seeded = new Set(seed.map((r) => key(r.author, r.text)))
  const ours = docs.filter((d) => !d.phone?.trim() && seeded.has(key(str(d.author), str(d.text))))
  const unpublish = ours.filter((d) => d.published).map((d) => d.id)
  const lines: PlanLine[] = unpublish.map((id) => ({
    area,
    status: 'change' as const,
    text: `unpublish seed review #${id} «${str(ours.find((d) => d.id === id)?.author)}»`,
  }))
  const already = ours.length - unpublish.length
  if (already)
    lines.push({ area, status: 'done', text: `${already} seed review(s) already unpublished` })
  if (!ours.length) lines.push({ area, status: 'done', text: 'no seed reviews in the base' })
  const others = docs.length - ours.length
  if (others) lines.push({ area, status: 'done', text: `${others} other review(s) not touched` })
  return { lines, unpublish }
}
