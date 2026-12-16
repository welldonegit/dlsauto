import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { getPayload } from 'payload'

import {
  LEGAL_EDITS,
  type LayoutBlock,
  legalDrift,
  type PickupDoc,
  type PlanLine,
  planChannelNote,
  planLegalEdit,
  planPageLayout,
  planPickupSchedule,
  planSettings,
  ZP_SCHEDULE,
} from '../src/lib/client-1612/apply'
import { LEGAL_DIR, LEGAL_PAGES, legalPageData } from '../src/lib/legal/pages'
import config from '../src/payload.config'

/**
 * `pnpm apply:client-1612 [--write]` — the client's answers of 16.12 on an
 * existing base (prod), as `db:seed` gives them on a clean one
 * (docs/stages/STAGE_CLIENT_BRIEF_1612_PROMPT.md):
 *  1) settings: three phones, 096 first;
 *  2) settings: Telegram / Viber links on 096 (`socials.*` not touched);
 *  3) settings: email dlsrozborka@gmail.com (`notifyEmail` not touched);
 *  4) «Запоріжжя»: Пн–Пт 9:00–18:00, Сб 9:00–15:00 — and the texts that carry
 *     the schedule (FAQ, «Переваги» chip, «Про компанію», «Контакти» caption
 *     uk/ru, «Доставка та оплата»);
 *  5) «Гарантія та повернення»: who pays the return delivery, the client's words.
 * Legal pages: only the changed part of the text is replaced (the same edit is
 * in scripts/seed/legal, so `seed:legal --write` keeps it); how else the base
 * differs from the .md files is printed, not fixed. Default is a dry run;
 * `--write` writes; a repeated run changes nothing. Drops the web cache at the
 * end. Run it in the worker container (scripts/ ship in its image).
 */

const MARK: Record<PlanLine['status'], string> = { change: '→', done: '=', skipped: '!' }
const short = (s: string, n = 110) => (s.length > n ? `${s.slice(0, n)}…` : s)

async function run(): Promise<void> {
  const write = process.argv.includes('--write')
  const payload = await getPayload({ config })
  const log = (m: string) => payload.logger.info(`[apply:client-1612] ${m}`)
  const plan: PlanLine[] = []
  const writes: { what: string; run: () => Promise<unknown> }[] = []
  const drift: string[] = []

  // ---- settings
  const settings = await payload.findGlobal({ slug: 'settings', depth: 0, locale: 'uk' })
  const set = planSettings(settings)
  plan.push(...set.lines)
  const ukNote = planChannelNote('uk', settings.channelNotes?.phone)
  if (ukNote.line) plan.push(ukNote.line)
  const ukData: Record<string, unknown> = { ...(set.data ?? {}) }
  // The whole group (its other captions as they are), not one key of it.
  if (ukNote.next) ukData.channelNotes = { ...settings.channelNotes, phone: ukNote.next }
  if (Object.keys(ukData).length)
    writes.push({
      what: 'settings (uk)',
      run: () => payload.updateGlobal({ slug: 'settings', locale: 'uk', data: ukData as never }),
    })
  // ru: only its own value (no fallback) — written only where set and old.
  const settingsRu = await payload.findGlobal({
    slug: 'settings',
    depth: 0,
    locale: 'ru',
    fallbackLocale: false,
  })
  const ruNote = planChannelNote('ru', settingsRu.channelNotes?.phone)
  if (ruNote.line) plan.push(ruNote.line)
  if (ruNote.next) {
    const channelNotes = { ...settingsRu.channelNotes, phone: ruNote.next }
    writes.push({
      what: 'settings (ru)',
      run: () =>
        payload.updateGlobal({
          slug: 'settings',
          locale: 'ru',
          data: { channelNotes } as never,
        }),
    })
  }

  // ---- pickup point «Запоріжжя»
  const zp = (
    await payload.find({
      collection: 'pickup-points',
      where: { name: { equals: ZP_SCHEDULE.name } },
      locale: 'uk',
      limit: 1,
      depth: 0,
      pagination: false,
    })
  ).docs[0] as PickupDoc | undefined
  const sch = planPickupSchedule(zp ?? null)
  plan.push(sch.line)
  if (zp && sch.schedule) {
    const schedule = sch.schedule
    writes.push({
      what: 'pickup point schedule',
      run: () =>
        payload.update({
          collection: 'pickup-points',
          id: zp.id,
          data: { schedule: schedule as never },
        }),
    })
  }

  // ---- «Головна», «Про компанію»
  for (const slug of ['home', 'about'] as const) {
    const doc = (
      await payload.find({
        collection: 'pages',
        where: { slug: { equals: slug } },
        limit: 1,
        depth: 0,
        locale: 'uk',
        pagination: false,
      })
    ).docs[0]
    if (!doc) {
      plan.push({ area: `/${slug}`, status: 'skipped', text: 'page not found' })
      continue
    }
    const { lines, layout } = planPageLayout(slug, (doc.layout ?? []) as LayoutBlock[])
    plan.push(...lines)
    // An own ru text with the old schedule (not written here) — say so.
    const ru = await payload.findByID({
      collection: 'pages',
      id: doc.id,
      depth: 0,
      locale: 'ru',
      fallbackLocale: false,
    })
    if (/Пн–Сб 9:00–1[78]:00|Пн–Сб 9–18/.test(JSON.stringify(ru.layout ?? [])))
      plan.push({
        area: `/${slug}`,
        status: 'skipped',
        text: 'ru: own text with the old schedule — not touched, check in the admin (ru)',
      })
    // Block and row ids are kept → Payload keeps their ru texts.
    if (layout)
      writes.push({
        what: `/${slug} layout`,
        run: () =>
          payload.update({
            collection: 'pages',
            id: doc.id,
            locale: 'uk',
            data: { layout: layout as never },
          }),
      })
  }

  // ---- legal pages
  for (const source of LEGAL_PAGES) {
    const md = readFileSync(path.join(LEGAL_DIR, source.file), 'utf8')
    const after = legalPageData(source, md)
    const pDoc = (
      await payload.find({
        collection: 'pages',
        where: { slug: { equals: source.slug } },
        limit: 1,
        depth: 0,
        locale: 'uk',
        pagination: false,
      })
    ).docs[0]
    const layout = (pDoc?.layout ?? []) as { blockType: string; content?: unknown }[]
    const blockAt = layout.findIndex((b) => b.blockType === 'richText')
    let stored: unknown = pDoc ? (layout[blockAt]?.content ?? { root: { children: [] } }) : null

    const edit = LEGAL_EDITS.find((e) => e.slug === source.slug)
    if (edit) {
      if (!md.includes(edit.after))
        throw new Error(`${source.file}: the new text is not in the file — fix LEGAL_EDITS`)
      // Each earlier version of the .md text: the first not «skipped» wins.
      const tries = edit.before.map((b) =>
        planLegalEdit(
          `/${source.slug}`,
          edit.what,
          stored,
          legalPageData(source, md.replace(edit.after, b)).layout[0].content,
          after.layout[0].content,
        ),
      )
      const r = tries.find((t) => t.line.status !== 'skipped') ?? tries[0]
      plan.push(r.line)
      if (pDoc && r.content) {
        const content = r.content
        stored = content
        const next = layout.map((b, i) => (i === blockAt ? { ...b, content } : b))
        writes.push({
          what: `/${source.slug} text`,
          run: () =>
            payload.update({
              collection: 'pages',
              id: pDoc.id,
              locale: 'uk',
              data: { layout: next as never },
            }),
        })
      }
    }

    // Base vs .md besides this change — shown only.
    if (!pDoc) {
      drift.push(`/${source.slug}: not in the base`)
      continue
    }
    const d = legalDrift(stored, after.layout[0].content)
    const title =
      pDoc.title !== after.title ? [`title: base «${pDoc.title}», .md «${after.title}»`] : []
    if (!d.onlyBase.length && !d.onlyMd.length && !title.length)
      drift.push(`/${source.slug}: same as ${source.file}`)
    else {
      drift.push(`/${source.slug}: differs from ${source.file}`)
      for (const t of title) drift.push(`    ${t}`)
      for (const t of d.onlyBase) drift.push(`    only in the base: «${short(t)}»`)
      for (const t of d.onlyMd) drift.push(`    only in the .md:  «${short(t)}»`)
    }
  }

  // ---- report
  for (const l of plan) log(`${MARK[l.status]} ${l.area}: ${l.text}`)
  const n = (s: PlanLine['status']) => plan.filter((l) => l.status === s).length
  log(`plan: ${n('change')} change(s), ${n('done')} already done, ${n('skipped')} skipped`)
  log('legal pages, base vs scripts/seed/legal besides this change (not fixed here):')
  for (const l of drift) log(`  ${l}`)
  if (!write) {
    log('dry run: nothing written. Re-run with --write to apply.')
    return
  }
  for (const w of writes) {
    await w.run()
    log(`written: ${w.what}`)
  }
  log(`done: ${writes.length} write(s)`)
  await revalidateWebAfterScript('apply:client-1612')
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
