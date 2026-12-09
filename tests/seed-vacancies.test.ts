import { describe, expect, it } from 'vitest'

import {
  type SeedVacanciesDeps,
  VACANCIES,
  VACANCIES_PAGE_TEXT,
  isVacanciesPageFilled,
  seedVacanciesIfEmpty,
} from '../scripts/seed/vacancies'

/** In-memory stand-ins for Payload: a vacancies table, the global, the media library. */
function harness(state: {
  vacancies?: number
  page?: Record<string, unknown> | null
  media?: Record<string, number>
}) {
  const created: unknown[] = []
  const writes: Record<string, unknown>[] = []
  const logs: string[] = []
  const deps: SeedVacanciesDeps = {
    countVacancies: async () => (state.vacancies ?? 0) + created.length,
    createVacancy: async (v) => created.push(v),
    readPage: async () => state.page ?? null,
    writePage: async (d) => writes.push(d),
    findMedia: async (f) => state.media?.[f] ?? null,
    log: (m) => logs.push(m),
  }
  return { deps, created, writes, logs }
}

/** The global as an untouched record reads with `locale: 'all'`. */
const EMPTY_PAGE = {
  id: 1,
  globalType: 'vacanciesPage',
  heading: {},
  intro: { uk: null, ru: null },
  heroImage: null,
  reasons: [],
  updatedAt: '2026-12-09T10:00:00.000Z',
  createdAt: '2026-12-09T10:00:00.000Z',
}

describe('seed:vacancies — only empty (owner 09.12)', () => {
  it('fills an empty base: the three vacancies, the page texts and found photos', async () => {
    const h = harness({
      page: EMPTY_PAGE,
      media: { 'contacts-gate.jpg': 11, 'about-ceh.jpg': 12 },
    })
    const res = await seedVacanciesIfEmpty(h.deps)
    expect(res).toEqual({ vacancies: 'created', page: 'filled', missingPhotos: [] })
    expect(h.created).toEqual(VACANCIES)
    expect(h.writes).toEqual([{ ...VACANCIES_PAGE_TEXT, heroImage: 11, whyImage: 12 }])
  })

  it('one vacancy record (even unpublished) → vacancies untouched, said in the output', async () => {
    const h = harness({ vacancies: 1, page: EMPTY_PAGE })
    const res = await seedVacanciesIfEmpty(h.deps)
    expect(res.vacancies).toBe('skipped')
    expect(h.created).toHaveLength(0)
    expect(h.logs.join('\n')).toMatch(/vacancies: skipped/)
    expect(res.page).toBe('filled')
  })

  it('one filled field of the global (any locale) → global untouched, said in the output', async () => {
    for (const page of [
      { ...EMPTY_PAGE, heading: { uk: 'Робота' } },
      { ...EMPTY_PAGE, intro: { uk: null, ru: 'Работа' } },
      { ...EMPTY_PAGE, heroImage: 5 },
      { ...EMPTY_PAGE, reasons: [{ id: 'a', title: { uk: 'X' } }] },
    ]) {
      const h = harness({ page, media: { 'contacts-gate.jpg': 11 } })
      const res = await seedVacanciesIfEmpty(h.deps)
      expect(res.page).toBe('skipped')
      expect(h.writes).toHaveLength(0)
      expect(h.logs.join('\n')).toMatch(/skipped — the global already has filled fields/)
      expect(res.vacancies).toBe('created')
    }
  })

  it('a photo missing from the media library → field left empty, reported, no failure', async () => {
    const h = harness({ page: EMPTY_PAGE, media: { 'about-ceh.jpg': 12 } })
    const res = await seedVacanciesIfEmpty(h.deps)
    expect(res.missingPhotos).toEqual(['contacts-gate.jpg'])
    expect(h.writes[0]).toMatchObject({ heroImage: null, whyImage: 12 })
    expect(h.logs.join('\n')).toMatch(/«contacts-gate\.jpg» not found .* left empty/)
  })

  it('a second run changes nothing', async () => {
    const h = harness({ page: EMPTY_PAGE })
    await seedVacanciesIfEmpty(h.deps)
    const filled = { ...EMPTY_PAGE, ...h.writes[0] }
    const again = harness({ vacancies: 3, page: filled })
    expect(await seedVacanciesIfEmpty(again.deps)).toEqual({
      vacancies: 'skipped',
      page: 'skipped',
      missingPhotos: [],
    })
  })

  it('isVacanciesPageFilled ignores ids and timestamps', () => {
    expect(isVacanciesPageFilled(null)).toBe(false)
    expect(isVacanciesPageFilled(EMPTY_PAGE)).toBe(false)
    expect(isVacanciesPageFilled({ ...EMPTY_PAGE, emptyText: { uk: '  ' } })).toBe(false)
    expect(isVacanciesPageFilled({ ...EMPTY_PAGE, listHeading: { uk: 'Відкриті' } })).toBe(true)
  })
})
