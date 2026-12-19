import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { getPayload } from 'payload'

import {
  type ItemPlan,
  type OpenHiddenFile,
  planItem,
  type PlanKind,
  type SiteCard,
} from '../src/lib/open-hidden-1912/apply'
import config from '../src/payload.config'

/**
 * `pnpm apply:open-hidden --file=<json> [--write]` — opens the hidden «на
 * перевірці» cards the owner checked by name (STAGE_OPEN_HIDDEN_1912_PROMPT.md,
 * owner 19.12): reasons from the file's `clearReasons` removed, `needsReview`
 * off, status `in_stock`, the model moved by `skuPrefix` when asked. The
 * article, previousSkus, alsoFits and price stay as they are. The rules —
 * `src/lib/open-hidden-1912/apply.ts`; the data —
 * `scripts/apply-open-hidden-1912.json`. Default is a dry run (plan «було →
 * стане»); `--write` writes through the local API with hooks, one card's
 * failed save is a line and the rest go on; a repeated run changes nothing.
 * Nothing goes to KeyCRM or Prom. Drops the web cache at the end. Run it in the
 * worker container (scripts/ ship in its image).
 */

type Rel = number | { id: number } | null | undefined
const relId = (v: Rel) => (v == null ? null : typeof v === 'object' ? v.id : v)
const SIDE_RULES = new Set(['lr', 'fb', 'seat'])
const HEAD: Record<PlanKind, string> = { open: 'opens', unchanged: 'без змін', refused: 'refused' }

async function run(): Promise<void> {
  const write = process.argv.includes('--write')
  const fileArg = process.argv.find((a) => a.startsWith('--file='))?.slice('--file='.length)
  if (!fileArg) throw new Error('usage: pnpm apply:open-hidden --file=<json> [--write]')
  // console, not payload.logger: the plan must be printed whole before process.exit.
  const log = (m: string) => console.log(`[apply:open-hidden] ${m}`)
  const data = JSON.parse(readFileSync(path.resolve(fileArg), 'utf8')) as OpenHiddenFile
  if (!Array.isArray(data.clearReasons) || !Array.isArray(data.items))
    throw new Error(`${fileArg}: expected { clearReasons: [], items: [] }`)

  const payload = await getPayload({ config })
  const models = (
    await payload.find({ collection: 'models', limit: 1000, depth: 0, pagination: false })
  ).docs
  const modelById = new Map(models.map((m) => [m.id, m]))
  const byPrefix = (prefix: string) => models.filter((m) => m.skuPrefix === prefix)

  const plans: { plan: ItemPlan; id: number | null }[] = []
  for (const item of data.items) {
    const found = (
      await payload.find({
        collection: 'products',
        where: { sku: { equals: item.sku } },
        depth: 0,
        locale: 'uk',
        limit: 2,
        overrideAccess: true,
      })
    ).docs
    const doc = found.length === 1 ? found[0] : null
    let card: SiteCard | null = null
    if (doc) {
      const pt = relId(doc.partType as Rel)
      const rule = pt
        ? ((await payload.findByID({ collection: 'part-types', id: pt, depth: 0 }))
            .positionRule as string)
        : null
      const modelId = relId(doc.model as Rel)
      card = {
        sku: doc.sku,
        name: doc.name,
        status: doc.status as string,
        lifecycle: (doc.lifecycle as string | null | undefined) ?? null,
        needsReview: doc.needsReview === true,
        reasons: (doc.reviewReasons ?? []) as string[],
        quantity: doc.quantity ?? 0,
        keycrmOfferId: (doc.keycrmOfferId as number | null | undefined) ?? null,
        model:
          modelId == null
            ? null
            : ((modelById.get(modelId)?.skuPrefix as string | null | undefined) ?? null),
        sideMissing: !!rule && SIDE_RULES.has(rule) && (!doc.position || doc.position === 'none'),
      }
    }
    const plan = planItem(card, item, {
      clearReasons: data.clearReasons,
      modelMatches: item.model ? byPrefix(item.model).length : 1,
    })
    plans.push({ plan, id: doc?.id ?? null })
  }

  // ---- report
  for (const { plan } of plans) {
    log(`${plan.sku} «${plan.name ?? '—'}»: ${HEAD[plan.kind]}`)
    for (const l of plan.lines) log(`    ${l}`)
  }
  const of = (k: PlanKind) => plans.filter((p) => p.plan.kind === k)
  const opens = of('open')
  log(
    `plan: ${plans.length} item(s) — ${opens.length} to open (${opens.filter((p) => p.plan.patch?.model).length} with a model change), ` +
      `${of('unchanged').length} без змін, ${of('refused').length} refused`,
  )
  if (!write) {
    log('dry run: nothing written. Re-run with --write to apply.')
    return
  }
  let written = 0
  const failed: string[] = []
  for (const { plan, id } of opens) {
    const p = plan.patch!
    const dataOut: Record<string, unknown> = {
      reviewReasons: p.reviewReasons,
      needsReview: p.needsReview,
      status: p.status,
    }
    if (p.model) dataOut.model = byPrefix(p.model)[0].id
    try {
      await payload.update({
        collection: 'products',
        id: id!,
        data: dataOut,
        locale: 'uk',
        depth: 0,
        overrideAccess: true,
      })
      written++
      log(`written: ${plan.sku}`)
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)
      failed.push(plan.sku)
      log(`not saved: ${plan.sku} — ${why}`)
    }
  }
  log(
    `done: ${written} card(s) opened, ${failed.length} not saved${failed.length ? ` (${failed.join(', ')})` : ''}`,
  )
  await revalidateWebAfterScript('apply:open-hidden')
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
