import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { getPayload } from 'payload'

import {
  type CardPlan,
  nextFreeSku,
  planCard,
  type PlanLine,
  type SiteCard,
  type TableCard,
} from '../src/lib/client-table-1612/apply'
import { usedSkusBesidesCurrent } from '../src/lib/product-import/issued'
import { parseSku, skuPrefixFor } from '../src/lib/rules/sku'
import config from '../src/payload.config'
import { MODELS } from './seed/catalog-reference'

/**
 * `pnpm apply:client-table-1612 [--write]` — the client's table of 16.12 on the
 * 31 site cards it is uniquely linked to (STAGE_CLIENT_TABLE_1612_OPEN_PROMPT.md,
 * owner 17.12): model from «Авто» (a new prefix → the next free article at its
 * end, old article → previousSkus), the price of «від» cards, characteristics
 * and OEM where empty; the review reasons the table closes are removed and a
 * card left without reasons is opened with the Prom import's status (Р58). The
 * rules — `src/lib/client-table-1612/apply.ts`; the data —
 * `scripts/apply-client-table-1612.json`. Default is a dry run (plan «було →
 * стане»); `--write` writes; a repeated run changes nothing. Drops the web
 * cache at the end. Run it in the worker container (scripts/ ship in its image).
 */

type Rel = number | { id: number } | null | undefined
const relId = (v: Rel) => (v == null ? null : typeof v === 'object' ? v.id : v)
const MARK: Record<PlanLine['status'], string> = { change: '→', keep: '=', skip: '!' }
const SIDE_RULES = new Set(['lr', 'fb', 'seat'])

async function run(): Promise<void> {
  const write = process.argv.includes('--write')
  const payload = await getPayload({ config })
  // console, not payload.logger: the plan must be printed whole before process.exit.
  const log = (m: string) => console.log(`[apply:client-table-1612] ${m}`)
  const data = JSON.parse(
    readFileSync(path.resolve('scripts/apply-client-table-1612.json'), 'utf8'),
  ) as { cards: TableCard[] }

  const models = (
    await payload.find({ collection: 'models', limit: 1000, depth: 0, pagination: false })
  ).docs
  const modelById = new Map(models.map((m) => [m.id, m]))
  const modelBySlug = new Map(models.map((m) => [m.slug as string, m]))
  const slugOf = (v: Rel) => {
    const id = relId(v)
    return id == null ? null : ((modelById.get(id)?.slug as string | undefined) ?? null)
  }
  const unknown = data.cards.map((c) => c.model).filter((s) => s && !modelBySlug.has(s))
  if (unknown.length) throw new Error(`models not in the base: ${unknown.join(', ')}`)

  const taken = new Map<string, string[]>() // prefix → articles given in this run
  const plans: { plan: CardPlan; id: number | null }[] = []
  for (const t of data.cards) {
    const p = (
      await payload.find({
        collection: 'products',
        where: { or: [{ sku: { equals: t.sku } }, { previousSkus: { contains: t.sku } }] },
        depth: 0,
        locale: 'uk',
        limit: 2,
        overrideAccess: true,
      })
    ).docs
    if (p.length !== 1) {
      plans.push({
        id: null,
        plan: {
          sku: t.sku,
          lines: [
            { status: 'skip', text: p.length ? 'several cards — not touched' : 'card not found' },
          ],
          patch: null,
          opens: false,
          staysHidden: null,
        },
      })
      continue
    }
    const doc = p[0]
    const pt = relId(doc.partType as Rel)
    const rule = pt
      ? ((await payload.findByID({ collection: 'part-types', id: pt, depth: 0 }))
          .positionRule as string)
      : null
    const card: SiteCard = {
      sku: doc.sku,
      status: doc.status as string,
      needsReview: doc.needsReview === true,
      reasons: (doc.reviewReasons ?? []) as string[],
      model: slugOf(doc.model as Rel),
      alsoFits: (doc.alsoFits ?? []).map((m) => slugOf(m as Rel)).filter((s): s is string => !!s),
      price: doc.price ?? null,
      specValues: (doc.specValues ?? []).map((s) => ({
        id: s.id ?? null,
        key: s.key ?? '',
        label: s.label,
        value: s.value ?? '',
      })),
      oem: (doc.oem ?? []).map((o) => ({ id: o.id ?? null, number: o.number })),
      previousSkus: (doc.previousSkus ?? []) as string[],
      keycrmOfferId: (doc.keycrmOfferId as number | null | undefined) ?? null,
      sideMissing: !!rule && SIDE_RULES.has(rule) && (!doc.position || doc.position === 'none'),
    }

    // The article for a new model: the next free one at the end of its prefix.
    let newSku: string | null = null
    if (t.model && t.model !== card.model) {
      const cat = relId(doc.category as Rel)
      const categorySlug = cat
        ? ((await payload.findByID({ collection: 'categories', id: cat, depth: 0 })).slug as string)
        : null
      const prefix = skuPrefixFor({
        categorySlug,
        modelPrefix: (modelBySlug.get(t.model)?.skuPrefix as string | undefined) ?? null,
      })
      if (parseSku(card.sku)?.prefix !== prefix) {
        const existing = (
          await payload.find({
            collection: 'products',
            where: { sku: { like: `${prefix}-` } },
            limit: 10000,
            depth: 0,
            pagination: false,
            overrideAccess: true,
          })
        ).docs.map((d) => d.sku as string)
        const { issued, previous } = await usedSkusBesidesCurrent(payload, prefix)
        newSku = nextFreeSku(prefix, [...existing, ...(taken.get(prefix) ?? [])], issued, previous)
      }
    }
    const plan = planCard(card, t, { models: MODELS, newSku })
    if (plan.patch?.sku) {
      const pre = parseSku(plan.patch.sku)!.prefix
      taken.set(pre, [...(taken.get(pre) ?? []), plan.patch.sku])
    }
    plans.push({ plan, id: doc.id })
  }

  // ---- report
  for (const { plan } of plans) {
    const head = plan.patch ? 'change' : 'no change'
    log(
      `${plan.sku}: ${head}${plan.opens ? ' — opens' : ''}${plan.staysHidden ? ` — stays hidden (${plan.staysHidden})` : ''}`,
    )
    for (const l of plan.lines) log(`    ${MARK[l.status]} ${l.text}`)
  }
  const changes = plans.filter((p) => p.plan.patch)
  log(
    `plan: ${plans.length} card(s), ${changes.length} to change, ${plans.filter((p) => p.plan.opens).length} to open, ` +
      `${plans.filter((p) => p.plan.staysHidden).length} stay hidden, ${plans.filter((p) => p.plan.patch?.sku).length} article change(s)`,
  )
  if (!write) {
    log('dry run: nothing written. Re-run with --write to apply.')
    return
  }
  for (const { plan, id } of changes) {
    const p = plan.patch!
    const dataOut: Record<string, unknown> = { ...p }
    if (p.model) dataOut.model = modelBySlug.get(p.model)!.id
    if (p.alsoFits) dataOut.alsoFits = p.alsoFits.map((s) => modelBySlug.get(s)!.id)
    if (p.specValues)
      dataOut.specValues = p.specValues.map(({ id: rid, ...r }) => (rid ? { id: rid, ...r } : r))
    if (p.oem) dataOut.oem = p.oem.map(({ id: rid, ...r }) => (rid ? { id: rid, ...r } : r))
    await payload.update({
      collection: 'products',
      id: id!,
      data: dataOut,
      locale: 'uk',
      depth: 0,
      overrideAccess: true,
    })
    log(`written: ${plan.sku}${p.sku ? ` → ${p.sku}` : ''}`)
  }
  log(`done: ${changes.length} card(s) written`)
  await revalidateWebAfterScript('apply:client-table-1612')
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
