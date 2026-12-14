import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { legalPageData, LEGAL_PAGES } from '@/lib/legal/pages'

import { VACANCIES } from '../../../scripts/seed/vacancies'
import {
  BENEFIT_WARRANTY,
  FAQ_WARRANTY,
  HERO_TILE,
  lexicalText,
  planPageLayout,
  planReviews,
  planSettings,
  planVacancy,
  planWarrantyPage,
  SETTINGS_1412,
  TEAM_BLOCK,
  VACANCY_SLYUSAR,
  type LayoutBlock,
  type PlanLine,
} from './apply'

const before = BENEFIT_WARRANTY.before
const home = (): LayoutBlock[] => [
  {
    blockType: 'hero',
    id: 'h',
    tiles: [
      { id: 't1', value: '1 200+', caption: 'деталей' },
      { id: 't2', value: HERO_TILE.before, caption: HERO_TILE.caption },
    ],
  },
  {
    blockType: 'hotOffers',
    id: 'ho',
    items: [
      { id: 'b1', title: 'Пікапи', link: '/catalog' },
      { id: 'b2', title: 'Пригін авто під замовлення', openDialog: 'car-order' },
      { id: 'b3', title: 'СТО', openDialog: 'sto' },
    ],
  },
  {
    blockType: 'whatElseWeDo',
    id: 'we',
    cards: [
      { id: 'c1', title: 'Ремонт', openDialog: 'sto' },
      { id: 'c2', title: 'Пригін авто', openDialog: 'car-order' },
    ],
  },
  {
    blockType: 'faq',
    id: 'f',
    items: [{ id: 'q1', question: FAQ_WARRANTY.question, answer: FAQ_WARRANTY.before }],
  },
  {
    blockType: 'benefits',
    id: 'bn',
    items: [
      { id: 'i1', label: 'Оплата', value: 'x' },
      {
        id: 'i2',
        label: 'Гарантія',
        badge: before.badge,
        value: before.value,
        pairs: before.pairs.map(([k, v], n) => ({ id: `p${n}`, k, v })),
      },
    ],
  },
]

const changes = (lines: { status: string }[]) => lines.filter((l) => l.status === 'change').length

describe('apply:client-1412 — pages', () => {
  it('home: drops car-order banners and cards, sets the 14-day warranty, keeps ids', () => {
    const { lines, layout } = planPageLayout('home', home())
    expect(changes(lines)).toBe(5) // banner, card, tile, FAQ, benefits card
    const hot = layout!.find((b) => b.blockType === 'hotOffers')!
    expect((hot.items as { id: string }[]).map((i) => i.id)).toEqual(['b1', 'b3'])
    const we = layout!.find((b) => b.blockType === 'whatElseWeDo')!
    expect((we.cards as { id: string }[]).map((i) => i.id)).toEqual(['c1'])
    const tile = (layout![0].tiles as { id: string; value: string }[])[1]
    expect(tile).toMatchObject({ id: 't2', value: HERO_TILE.after })
    const faq = (layout!.find((b) => b.blockType === 'faq')!.items as { answer: string }[])[0]
    expect(faq.answer).toBe(FAQ_WARRANTY.after)
    const card = (
      layout!.find((b) => b.blockType === 'benefits')!.items as Record<string, unknown>[]
    )[1]
    expect(card).toMatchObject({ badge: 'на всі деталі', value: '14 днів' })
    expect(card.pairs).toEqual([
      { id: 'p0', k: 'Гарантія', v: '14 днів' },
      { id: 'p1', k: 'Обмін', v: '14 днів' },
      { id: 'p2', k: 'Повернення', v: '14 днів' },
    ])
  })

  it('home: a second run changes nothing', () => {
    const first = planPageLayout('home', home()).layout!
    const second = planPageLayout('home', first)
    expect(changes(second.lines)).toBe(0)
    expect(second.layout).toBeNull()
  })

  it('home: a value edited by hand is skipped, the rest applied', () => {
    const l = home()
    ;(l[0].tiles as { value: string }[])[1].value = '21 день'
    const { lines, layout } = planPageLayout('home', l)
    expect(lines.find((x) => x.text.startsWith('hero tile'))?.status).toBe('skipped')
    expect((layout![0].tiles as { value: string }[])[1].value).toBe('21 день')
    expect(changes(lines)).toBe(4)
  })

  it('home: a benefits card with one pair edited is left whole', () => {
    const l = home()
    const card = (l[4].items as { pairs: { v: string }[] }[])[1]
    card.pairs[1].v = '45 днів'
    const { lines, layout } = planPageLayout('home', l)
    expect(lines.find((x) => x.text.startsWith('«Переваги»'))?.status).toBe('skipped')
    const out = (layout!.find((b) => b.blockType === 'benefits')!.items as { value: string }[])[1]
    expect(out.value).toBe(before.value)
  })

  const aboutPage = (team?: LayoutBlock): LayoutBlock[] => [
    { blockType: 'aboutHero', id: 'a' },
    { blockType: 'stats', id: 's' },
    { blockType: 'whatElseWeDo', id: 'w', cards: [{ id: 'c', openDialog: 'car-order' }] },
    ...(team ? [team] : []),
    { blockType: 'reviewsBlock', id: 'r' },
    { blockType: 'ctaText', id: 'x' },
  ]
  const ids = (l: LayoutBlock[]) => l.filter((b) => b.blockType !== 'team').map((b) => b.id)
  const teamLine = (lines: PlanLine[]) => lines.find((x) => x.text.startsWith('«Команда і цех»'))

  it('about: «Команда і цех» with photo and people → cleared, texts kept, order kept', () => {
    const { lines, layout } = planPageLayout(
      'about',
      aboutPage({
        blockType: 'team',
        id: 't',
        heading: 'Хто розбирає ваше авто',
        leadCaption: 'Запоріжжя, Південне шосе',
        lead: 7,
        members: [{ id: 'm', photo: 8, name: 'Дмитро', role: 'Розбирання' }],
      }),
    )
    expect(teamLine(lines)?.status).toBe('change')
    expect(changes(lines)).toBe(2) // + the car-order card
    expect(layout!.map((b) => b.id)).toEqual(['a', 's', 'w', 't', 'r', 'x'])
    const t = layout!.find((b) => b.blockType === 'team')!
    expect(t).toMatchObject({
      heading: 'Хто розбирає ваше авто',
      leadCaption: 'Запоріжжя, Південне шосе',
    })
    expect(t.lead).toBeNull()
    expect(t.members).toEqual([])
    expect(planPageLayout('about', layout!).layout).toBeNull()
  })

  it('about: no «Команда і цех» → the seed’s empty block between its neighbours', () => {
    const { lines, layout } = planPageLayout('about', aboutPage())
    expect(teamLine(lines)?.status).toBe('change')
    expect(layout!.map((b) => b.blockType)).toEqual([
      'aboutHero',
      'stats',
      'whatElseWeDo',
      'team',
      'reviewsBlock',
      'ctaText',
    ])
    expect(ids(layout!)).toEqual(['a', 's', 'w', 'r', 'x'])
    const t = layout!.find((b) => b.blockType === 'team')!
    expect(t).toMatchObject({
      heading: TEAM_BLOCK.heading,
      leadCaption: TEAM_BLOCK.leadCaption,
      members: [],
    })
    expect(t.lead).toBeUndefined()
    const again = planPageLayout('about', layout!)
    expect(changes(again.lines)).toBe(0)
    expect(again.layout).toBeNull()
  })

  it('about: block already in place and empty → already done', () => {
    const l = aboutPage({ blockType: 'team', id: 't', heading: 'Своє', lead: null, members: [] })
    l[2].cards = []
    const { lines, layout } = planPageLayout('about', l)
    expect(teamLine(lines)?.status).toBe('done')
    expect(changes(lines)).toBe(0)
    expect(layout).toBeNull()
  })

  it('about: no block and the seed neighbours not side by side → not inserted, «!»', () => {
    const l = aboutPage()
    l.splice(3, 0, { blockType: 'telegram', id: 'g' })
    const { lines, layout } = planPageLayout('about', l)
    expect(teamLine(lines)?.status).toBe('skipped')
    expect(layout!.some((b) => b.blockType === 'team')).toBe(false)
    expect(layout!.map((b) => b.id)).toEqual(['a', 's', 'w', 'g', 'r', 'x'])
  })
})

describe('apply:client-1412 — warranty page', () => {
  const src = LEGAL_PAGES.find((p) => p.slug === 'warranty')!
  const read = (f: string) => readFileSync(path.join(process.cwd(), f), 'utf8')
  const after = legalPageData(src, read('scripts/seed/legal/garantiia-ta-povernennia.md')).layout[0]
    .content
  const old = legalPageData(
    src,
    read('scripts/seed/client-1412/garantiia-ta-povernennia.before.md'),
  ).layout[0].content

  it('old seed text → change; new → done; edited → skipped; none → skipped', () => {
    expect(planWarrantyPage(old, old, after).status).toBe('change')
    expect(planWarrantyPage(after, old, after).status).toBe('done')
    const edited = structuredClone(old)
    ;(edited.root.children[0] as unknown as { children: { text: string }[] }).children[0].text =
      'Інше'
    expect(planWarrantyPage(edited, old, after).status).toBe('skipped')
    expect(planWarrantyPage(null, old, after).status).toBe('skipped')
  })

  it('the text of the new page no longer promises 30 / 60 days', () => {
    expect(lexicalText(after)).not.toMatch(/30 днів|60 днів/)
    expect(lexicalText(old)).toMatch(/60 днів/)
  })
})

describe('apply:client-1412 — vacancy', () => {
  const doc = {
    salary: 'за домовленістю',
    sections: [
      { id: 's1', title: 'Що потрібно робити', items: 'a;\nb.' },
      {
        id: 's2',
        title: 'Що пропонуємо',
        items: 'оплата за домовленістю, вчасно;\nобладнаний бокс та інструмент;',
      },
    ],
  }
  it('replaces the salary and only the pay line', () => {
    const { data } = planVacancy(doc)
    expect(data?.salary).toBe(VACANCY_SLYUSAR.salary.after)
    expect(data?.sections?.[1]).toEqual({
      id: 's2',
      title: 'Що пропонуємо',
      items: 'оплата — відсоток від виконаних робіт, вчасно;\nобладнаний бокс та інструмент;',
    })
    expect(data?.sections?.[0]).toEqual(doc.sections[0])
  })
  it('is a no-op on the new values; skips a salary edited by hand', () => {
    const { data } = planVacancy(doc)
    expect(planVacancy({ ...doc, ...data }).data).toBeNull()
    const r = planVacancy({ ...doc, salary: '30 000 грн' })
    expect(r.lines[0].status).toBe('skipped')
    expect(r.data?.salary).toBeUndefined()
  })
})

describe('apply:client-1412 — settings', () => {
  it('sets TikTok / Telegram over the seed values, clears the seed email', () => {
    const { data } = planSettings({
      email: 'info@dlsauto.com.ua',
      socials: { telegram: 'https://t.me/dlsauto', tiktok: '#', instagram: '#' },
    })
    expect(data).toEqual({
      email: null,
      socials: {
        telegram: SETTINGS_1412.telegram.after,
        tiktok: SETTINGS_1412.tiktok.after,
        instagram: '#',
      },
    })
  })
  it('keeps values set by hand; a second run is a no-op', () => {
    const r = planSettings({
      email: 'sales@example.com',
      socials: { telegram: 'https://t.me/other', tiktok: '' },
    })
    expect(r.lines.filter((l) => l.status === 'skipped')).toHaveLength(2)
    expect(r.data).toEqual({
      socials: { telegram: 'https://t.me/other', tiktok: SETTINGS_1412.tiktok.after },
    })
    expect(
      planSettings({
        email: null,
        socials: { telegram: SETTINGS_1412.telegram.after, tiktok: SETTINGS_1412.tiktok.after },
      }).data,
    ).toBeNull()
  })
})

describe('apply:client-1412 — reviews', () => {
  const seed = [
    { author: 'Олександр', text: 'Замовляв фару' },
    { author: 'Дмитро', text: 'Шукав дзеркало' },
  ]
  it('unpublishes only published seed reviews without a phone', () => {
    const { unpublish } = planReviews(
      [
        { id: 1, author: 'Олександр', text: 'Замовляв фару', published: true },
        { id: 2, author: 'Дмитро', text: 'Шукав дзеркало', published: false },
        // Same author, own text — a real review.
        { id: 3, author: 'Олександр', text: 'Інший відгук', published: true },
        // Seed text but with a phone — came from the form.
        { id: 4, author: 'Дмитро', text: 'Шукав дзеркало', phone: '+380', published: true },
      ],
      seed,
    )
    expect(unpublish).toEqual([1])
  })
})

describe('apply:client-1412 — the new values are the seed’s', () => {
  const seedTs = readFileSync(path.join(process.cwd(), 'scripts/seed.ts'), 'utf8')
  it('home texts', () => {
    expect(seedTs).toContain(`{ value: '${HERO_TILE.after}', caption: '${HERO_TILE.caption}'`)
    expect(seedTs).toContain(FAQ_WARRANTY.after)
    for (const [k, v] of BENEFIT_WARRANTY.after.pairs)
      expect(seedTs).toContain(`{ k: '${k}', v: '${v}' }`)
  })
  it('settings and blocks', () => {
    expect(seedTs).toContain(`telegram: '${SETTINGS_1412.telegram.after}'`)
    expect(seedTs).toContain(`tiktok: '${SETTINGS_1412.tiktok.after}'`)
    expect(seedTs).not.toContain(SETTINGS_1412.seedEmail)
    expect(seedTs).toContain(
      `heading: '${TEAM_BLOCK.heading}',\n      leadCaption: '${TEAM_BLOCK.leadCaption}',\n      members: [],`,
    )
    expect(seedTs).not.toContain('car-order')
  })
  it('vacancy', () => {
    const v = VACANCIES.find((x) => x.slug === VACANCY_SLYUSAR.slug)!
    expect(v.salary).toBe(VACANCY_SLYUSAR.salary.after)
    expect(v.sections.find((s) => s.title === VACANCY_SLYUSAR.offerSection)?.items).toContain(
      VACANCY_SLYUSAR.offerLine.after,
    )
  })
})
