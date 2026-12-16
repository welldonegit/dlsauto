import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { lexicalText } from '@/lib/client-1412/apply'
import { DEFAULT_SCHEDULE_LINE } from '@/lib/hours'
import { formatScheduleLabel } from '@/lib/schedule'
import { LEGAL_DIR, LEGAL_PAGES, legalPageData } from '@/lib/legal/pages'

import {
  BENEFIT_SHIP_TAG,
  HOME_FAQ_PICKUP,
  LEGAL_EDITS,
  legalDrift,
  PHONES,
  planChannelNote,
  planLegalEdit,
  planPageLayout,
  planPickupSchedule,
  planSettings,
  SCHEDULE_TEXT,
  SETTINGS_1612,
  ZP_SCHEDULE,
  type LayoutBlock,
  type PlanLine,
} from './apply'

const statuses = (lines: PlanLine[]) => lines.map((l) => l.status)

const OLD_FAQ =
  'Так, більшість клієнтів забирають замовлення самі. Ми за адресою Запоріжжя, Південне шосе, працюємо Пн–Сб 9:00–17:00. Напишіть або зателефонуйте перед приїздом — відкладемо деталь і підготуємо її до огляду.'

const home = (): LayoutBlock[] => [
  {
    blockType: 'faq',
    id: 'f',
    items: [
      { id: 'q1', question: 'Як швидко відправите замовлення?', answer: 'До 15:00 — того ж дня.' },
      { id: 'q2', question: HOME_FAQ_PICKUP, answer: OLD_FAQ },
    ],
  },
  {
    blockType: 'benefits',
    id: 'b',
    items: [
      {
        id: 'c1',
        label: 'Відправка',
        tag: 'Пн–Сб 9–18',
        note: 'Підтверджуємо замовлення дзвінком',
      },
      { id: 'c2', label: 'Гарантія', tag: 'Гарантовано' },
    ],
  },
]
const about = (address = 'Запоріжжя, Південне шосе · Пн–Сб 9:00–17:00'): LayoutBlock[] => [
  { blockType: 'whatElseWeDo', id: 'w' },
  { blockType: 'ctaText', id: 'c', heading: 'Зв’яжіться з нами', address },
]

describe('apply:client-1612 — settings', () => {
  const seedState = {
    phones: PHONES.map((number, i) => ({ id: String(i), number })),
    email: null,
    messengers: { telegram: 'https://t.me/dlsauto', viber: 'viber://chat?number=%2B380986401357' },
  }

  it('phones already right → done; messengers on 096; email set', () => {
    const { lines, data } = planSettings(seedState)
    expect(statuses(lines)).toEqual(['done', 'change', 'change', 'change'])
    expect(data).toEqual({
      messengers: {
        telegram: 'https://t.me/+380966401357',
        viber: 'viber://chat?number=%2B380966401357',
      },
      email: 'dlsrozborka@gmail.com',
    })
    expect(data).not.toHaveProperty('phones')
  })

  it('the old seed email is replaced; a second run is a no-op', () => {
    expect(planSettings({ ...seedState, email: 'info@dlsauto.com.ua' }).data?.email).toBe(
      'dlsrozborka@gmail.com',
    )
    const done = planSettings({
      phones: seedState.phones,
      email: SETTINGS_1612.email.after,
      messengers: { telegram: SETTINGS_1612.telegram.after, viber: SETTINGS_1612.viber.after },
    })
    expect(done.data).toBeNull()
    expect(statuses(done.lines)).toEqual(['done', 'done', 'done', 'done'])
  })

  it('phones in another order or missing → the three, 096 first', () => {
    const r = planSettings({ ...seedState, phones: [{ number: '+380 98 640 13 57' }] })
    expect(r.data?.phones).toEqual(PHONES.map((number) => ({ number })))
    // written differently but the same numbers → done
    const same = planSettings({
      ...seedState,
      phones: [{ number: '0966401357' }, { number: '+380986401357' }, { number: '073 640 13 57' }],
    })
    expect(same.lines[0].status).toBe('done')
  })

  it('values set by hand are left alone', () => {
    const r = planSettings({
      ...seedState,
      email: 'owner@example.com',
      messengers: { telegram: 'https://t.me/someone', viber: '' },
    })
    expect(statuses(r.lines)).toEqual(['done', 'skipped', 'change', 'skipped'])
    expect(r.data).toEqual({
      messengers: { telegram: 'https://t.me/someone', viber: SETTINGS_1612.viber.after },
    })
  })

  it('the first version of this command («9:00–18:00») → the new format', () => {
    const r = planChannelNote(
      'uk',
      'Якщо треба обговорити голосом. Пн–Пт 9:00–18:00, Сб 9:00–15:00',
    )
    expect(r.line?.status).toBe('change')
    expect(r.next).toBe(`Якщо треба обговорити голосом. ${SCHEDULE_TEXT.after}`)
  })

  it('«Контакти» phone caption: uk and ru each on their own value', () => {
    const uk = planChannelNote('uk', 'Якщо треба обговорити голосом. Пн–Сб 9:00–17:00')
    expect(uk.next).toBe(`Якщо треба обговорити голосом. ${SCHEDULE_TEXT.after}`)
    const ru = planChannelNote('ru', 'Якщо треба обговорити голосом. Пн–Сб 9:00–18:00')
    expect(ru.next).toBe(`Якщо треба обговорити голосом. ${SCHEDULE_TEXT.after}`)
    expect(planChannelNote('ru', null).line).toBeNull() // ru not set → falls back to uk
    expect(planChannelNote('uk', uk.next).line?.status).toBe('done')
    expect(planChannelNote('uk', 'Дзвоніть будь-коли').line?.status).toBe('skipped')
  })
})

describe('apply:client-1612 — pickup point', () => {
  it('migrated single row → the two client rows', () => {
    const r = planPickupSchedule({ id: 1, schedule: [...ZP_SCHEDULE.before] })
    expect(r.line.status).toBe('change')
    expect(formatScheduleLabel(r.schedule)).toBe(SCHEDULE_TEXT.after)
  })
  it('already new (in any day order or time spelling) → done; other → skipped', () => {
    expect(
      planPickupSchedule({
        id: 1,
        schedule: [
          { days: ['6'], opens: '09:00', closes: '15:00' },
          { days: ['5', '4', '3', '2', '1'], opens: '9:00', closes: '18:00' },
        ],
      }).line.status,
    ).toBe('done')
    const hand = planPickupSchedule({
      id: 1,
      schedule: [{ days: ['1', '2', '3', '4', '5'], opens: '8:00', closes: '17:00' }],
    })
    expect(hand.line.status).toBe('skipped')
    expect(hand.schedule).toBeNull()
    expect(planPickupSchedule(null).line.status).toBe('skipped')
  })
})

describe('apply:client-1612 — pages', () => {
  it('home: FAQ answer and the «Відправка» chip; ids and other texts kept', () => {
    const { lines, layout } = planPageLayout('home', home())
    expect(statuses(lines)).toEqual(['change', 'change'])
    const faq = (layout![0].items as { id: string; answer: string }[])[1]
    expect(faq.id).toBe('q2')
    expect(faq.answer).toBe(OLD_FAQ.replace('Пн–Сб 9:00–17:00', SCHEDULE_TEXT.after))
    const card = (layout![1].items as { id: string; tag: string; note: string }[])[0]
    expect(card).toMatchObject({ id: 'c1', tag: BENEFIT_SHIP_TAG.after })
    expect(card.note).toBe('Підтверджуємо замовлення дзвінком')
    // a second run changes nothing
    const again = planPageLayout('home', layout!)
    expect(again.layout).toBeNull()
    expect(statuses(again.lines)).toEqual(['done', 'done'])
  })

  it('home: a chip edited by hand is skipped, the FAQ still applied', () => {
    const l = home()
    ;(l[1].items as { tag: string }[])[0].tag = 'Щодня'
    const { lines } = planPageLayout('home', l)
    expect(statuses(lines)).toEqual(['change', 'skipped'])
  })

  it('about: the address line; no old schedule → skipped', () => {
    const r = planPageLayout('about', about())
    expect(r.layout?.[1].address).toBe(`Запоріжжя, Південне шосе · ${SCHEDULE_TEXT.after}`)
    expect(planPageLayout('about', r.layout!).layout).toBeNull()
    expect(planPageLayout('about', about('Запоріжжя')).lines[0].status).toBe('skipped')
  })
})

describe('apply:client-1612 — legal pages', () => {
  const read = (slug: string) => {
    const src = LEGAL_PAGES.find((p) => p.slug === slug)!
    const md = readFileSync(path.join(LEGAL_DIR, src.file), 'utf8')
    const edit = LEGAL_EDITS.find((e) => e.slug === slug)!
    return {
      edit,
      after: legalPageData(src, md).layout[0].content,
      before: legalPageData(src, md.replace(edit.after, edit.before[0])).layout[0].content,
    }
  }

  for (const slug of ['delivery', 'warranty']) {
    it(`${slug}: every earlier .md version → exactly the new .md`, () => {
      const { edit, after } = read(slug)
      const src = LEGAL_PAGES.find((p) => p.slug === slug)!
      const md = readFileSync(path.join(LEGAL_DIR, src.file), 'utf8')
      for (const b of edit.before) {
        const before = legalPageData(src, md.replace(edit.after, b)).layout[0].content
        const r = planLegalEdit(slug, edit.what, before, before, after)
        expect(lexicalText(r.content)).toBe(lexicalText(after))
      }
    })

    it(`${slug}: the .md holds the new text; old page → exactly the new .md, then done`, () => {
      const { edit, after, before } = read(slug)
      expect(lexicalText(after)).toContain(edit.after.replace(/^- /gm, ''))
      const r = planLegalEdit(slug, edit.what, before, before, after)
      expect(r.line.status).toBe('change')
      expect(lexicalText(r.content)).toBe(lexicalText(after))
      expect(planLegalEdit(slug, edit.what, r.content, before, after).line.status).toBe('done')
    })

    it(`${slug}: other differences of the stored text are kept and reported`, () => {
      const { edit, after, before } = read(slug)
      const stored = structuredClone(before) as { root: { children: unknown[] } }
      const extra = {
        type: 'paragraph',
        children: [{ type: 'text', text: 'Пункт, якого немає в .md' }],
      }
      stored.root.children.push(extra)
      const r = planLegalEdit(slug, edit.what, stored, before, after)
      expect(r.line.status).toBe('change')
      expect(lexicalText(r.content)).toContain('Пункт, якого немає в .md')
      expect(legalDrift(r.content, after)).toEqual({
        onlyBase: ['Пункт, якого немає в .md'],
        onlyMd: [],
      })
    })
  }

  it('warranty: the client’s words, verbatim; the old bullets are gone', () => {
    const { after } = read('warranty')
    const text = lexicalText(after)
    expect(text).toContain(
      'Якщо деталь не підійшла — доставку оплачує покупець. Якщо деталь з браком або ми надіслали не ту — оплачуємо ми.',
    )
    expect(text).not.toContain('в обидва боки')
  })

  it('a page whose text is neither → skipped; no page → skipped', () => {
    const { edit, after, before } = read('delivery')
    const other = {
      root: { children: [{ type: 'paragraph', children: [{ type: 'text', text: 'x' }] }] },
    }
    expect(planLegalEdit('delivery', edit.what, other, before, after).line.status).toBe('skipped')
    expect(planLegalEdit('delivery', edit.what, null, before, after).line.status).toBe('skipped')
  })
})

describe('apply:client-1612 — the new values are the seed’s', () => {
  const seedTs = readFileSync(path.join(process.cwd(), 'scripts/seed.ts'), 'utf8')
  it('settings', () => {
    expect(seedTs).toContain(`email: '${SETTINGS_1612.email.after}'`)
    expect(seedTs).toContain(`telegram: '${SETTINGS_1612.telegram.after}'`)
    expect(seedTs).toContain(`viber: '${SETTINGS_1612.viber.after}'`)
    for (const p of PHONES) expect(seedTs).toContain(`{ number: '${p}' }`)
    expect(seedTs).toContain('phone: `Якщо треба обговорити голосом. ${DEFAULT_SCHEDULE_LINE}`')
  })
  it('schedule and texts', () => {
    for (const r of ZP_SCHEDULE.after)
      expect(seedTs).toContain(
        `{ days: [${r.days.map((d) => `'${d}'`).join(', ')}], opens: '${r.opens}', closes: '${r.closes}' }`,
      )
    expect(seedTs).toContain(`tag: '${BENEFIT_SHIP_TAG.after}',`)
    expect(seedTs).toContain('працюємо ${DEFAULT_SCHEDULE_LINE}.')
    expect(SCHEDULE_TEXT.after).toBe(DEFAULT_SCHEDULE_LINE)
    expect(seedTs).toContain('address: `Запоріжжя, Південне шосе · ${DEFAULT_SCHEDULE_LINE}`')
    for (const old of SCHEDULE_TEXT.before) expect(seedTs).not.toContain(old)
  })
})
