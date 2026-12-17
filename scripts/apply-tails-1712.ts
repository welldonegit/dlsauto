import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { getPayload } from 'payload'

import {
  findSkuClashes,
  type LayoutBlock,
  type PlanLine,
  planAboutDialogs,
  planSkuClashes,
  type SkuProduct,
} from '../src/lib/tails-1712/apply'
import { usedSkusBesidesCurrent } from '../src/lib/product-import/issued'
import { formatSku, nextSkuSeq, SKIP_PREVIOUS_SKU } from '../src/lib/rules/sku'
import config from '../src/payload.config'

/**
 * `pnpm apply:tails-1712 [--write]` (docs/stages/STAGE_TAILS_1712_PROMPT.md):
 *  1) a product whose article is another product's old article (`previousSkus`):
 *     a never-published draft with no KeyCRM link gets the next free number of
 *     its prefix, the old article is not kept on it; anything else is shown;
 *  2) «Про компанію», «Що ще ми робимо»: «Ремонт у власному сервісі» opens
 *     «Запис на СТО», «Викуповуємо авто на розбірку» — «Викуп авто на розбірку»
 *     (only where the card's «Відкривати вікно заявки» is empty).
 * Default is a dry run; `--write` writes; a repeated run changes nothing. Drops
 * the web cache at the end. Run it in the worker container.
 */

const MARK: Record<PlanLine['status'], string> = { change: '→', done: '=', skipped: '!' }

async function run(): Promise<void> {
  const write = process.argv.includes('--write')
  const payload = await getPayload({ config })
  const log = (m: string) => payload.logger.info(`[apply:tails-1712] ${m}`)
  const plan: PlanLine[] = []
  const writes: { what: string; run: () => Promise<unknown> }[] = []

  // ---- 1) articles
  const all = await payload.find({
    collection: 'products',
    limit: 100000,
    depth: 0,
    pagination: false,
    overrideAccess: true,
    select: {
      sku: true,
      previousSkus: true,
      lifecycle: true,
      firstPublishedAt: true,
      keycrmOfferId: true,
      keycrmProductId: true,
    },
  })
  const products: SkuProduct[] = all.docs.map((d) => ({
    id: d.id as number,
    sku: String(d.sku ?? ''),
    previousSkus: Array.isArray(d.previousSkus) ? (d.previousSkus as string[]) : [],
    lifecycle: (d.lifecycle as string) ?? null,
    firstPublishedAt: (d.firstPublishedAt as string) ?? null,
    keycrmOfferId: (d.keycrmOfferId as number | string | null) ?? null,
    keycrmProductId: (d.keycrmProductId as number | string | null) ?? null,
  }))
  const current = products.map((p) => p.sku)
  const used = new Map<string, { issued: string[]; previous: string[] }>()
  for (const c of findSkuClashes(products)) {
    const m = /^([A-Z0-9]{2,5})-/.exec(c.product.sku)
    if (m && !used.has(m[1])) used.set(m[1], await usedSkusBesidesCurrent(payload, m[1]))
  }
  const skuPlan = planSkuClashes(findSkuClashes(products), (prefix, taken) => {
    const u = used.get(prefix) ?? { issued: [], previous: [] }
    return formatSku(prefix, nextSkuSeq(prefix, [...current, ...taken], u.issued, u.previous))
  })
  plan.push(...skuPlan.lines)
  for (const ch of skuPlan.changes)
    writes.push({
      what: `article ${ch.from} → ${ch.to}`,
      run: () =>
        payload.update({
          collection: 'products',
          id: ch.id,
          data: { sku: ch.to },
          depth: 0,
          overrideAccess: true,
          context: { [SKIP_PREVIOUS_SKU]: true },
        }),
    })

  // ---- 2) «Про компанію» cards
  const about = (
    await payload.find({
      collection: 'pages',
      where: { slug: { equals: 'about' } },
      limit: 1,
      depth: 0,
      locale: 'uk',
      pagination: false,
      overrideAccess: true,
    })
  ).docs[0]
  if (!about) plan.push({ area: '/about', status: 'skipped', text: 'page not found' })
  else {
    const { lines, layout } = planAboutDialogs((about.layout ?? []) as LayoutBlock[])
    plan.push(...lines)
    if (layout)
      writes.push({
        what: '/about layout',
        run: () =>
          payload.update({
            collection: 'pages',
            id: about.id,
            locale: 'uk',
            data: { layout: layout as never },
            overrideAccess: true,
          }),
      })
  }

  // ---- report
  for (const l of plan) log(`${MARK[l.status]} ${l.area}: ${l.text}`)
  const n = (s: PlanLine['status']) => plan.filter((l) => l.status === s).length
  log(`plan: ${n('change')} change(s), ${n('done')} already done, ${n('skipped')} skipped`)
  if (!write) {
    log('dry run: nothing written. Re-run with --write to apply.')
    return
  }
  for (const w of writes) {
    await w.run()
    log(`written: ${w.what}`)
  }
  log(`done: ${writes.length} write(s)`)
  await revalidateWebAfterScript('apply:tails-1712')
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
