/**
 * «ru-auto» (STAGE_RU_1 step 6, owner 20.12): every ~10 min, behind
 * `RU_AUTO_ENABLED=true`. A product whose ru differs from the translation of
 * its uk is rewritten by the same code as `apply:ru-products` — one transaction
 * per product, uk checked before and after, system flag in `context`. One whose
 * ru already matches but whose marks moved (never marked, stamp formula or a
 * used pair changed) gets its marks only — no ru write, no hooks, no cache
 * reset (STAGE_RU_4, owner 21.12). «Вручну»
 * groups are never touched. Unknown words go to «Словник перекладу» with no
 * translation and unpublished; «Кількість товарів» of unpublished rows is kept
 * up to date. The web cache is reset only when something was written. One run
 * at a time across processes (advisory lock shared with the command).
 */
import { log } from '@/integrations/http'
import { TAG } from '@/lib/data/revalidate'
import { productTag } from '@/lib/data/revalidate'
import { requestWebRevalidate } from '@/lib/keycrm/revalidate'
import { getPayloadClient } from '@/lib/payload'
import {
  loadDictionary,
  loadProducts,
  loadSpecLabels,
  writeProductMarks,
  writeProductRu,
} from '@/lib/ru/apply'
import {
  planDictionaryUpkeep,
  productTermIndex,
  type DictRowWithId,
} from '@/lib/ru/dictionary-auto'
import { openJournal, type Journal } from '@/lib/ru/journal'
import { withRuLock } from '@/lib/ru/lock'
import { planProductRu, specLabelsOf } from '@/lib/ru/products'

const SCOPE = 'ru-auto'
export const RU_AUTO_MS = 10 * 60_000

export function isRuAutoEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.RU_AUTO_ENABLED === 'true'
}

export type RuAutoResult = {
  skipped?: 'disabled' | 'locked'
  written: number
  errors: number
  stopped: boolean
  added: number
  recounted: number
  /** Products whose marks only were updated. */
  marked: number
}

export async function runRuAuto(): Promise<RuAutoResult> {
  const empty: RuAutoResult = {
    written: 0,
    errors: 0,
    stopped: false,
    added: 0,
    recounted: 0,
    marked: 0,
  }
  if (!isRuAutoEnabled()) return { ...empty, skipped: 'disabled' }
  const payload = await getPayloadClient()
  const run = await withRuLock(payload, async () => {
    const res = { ...empty }
    const { dict, rows } = await loadDictionary(payload)
    // ru labels of «Характеристики категорії» = ru names of the template keys (STAGE_RU_2).
    const specLabels = await loadSpecLabels(payload)
    const [uk, ru] = await Promise.all([loadProducts(payload, 'uk'), loadProducts(payload, 'ru')])
    const ruById = new Map(ru.map((d) => [d.id, d]))
    const missing = new Map<string, number>()
    const index: string[] = []
    const due: { id: number; slug: string | null | undefined }[] = []
    const marks: { id: number; plan: ReturnType<typeof planProductRu> }[] = []
    for (const u of uk) {
      const p = planProductRu(
        u,
        ruById.get(u.id) ?? { id: u.id },
        dict,
        specLabelsOf(specLabels, u),
      )
      for (const w of p.missing) missing.set(w, (missing.get(w) ?? 0) + 1)
      index.push(
        productTermIndex([
          u.name,
          u.conditionText,
          ...(u.specs ?? []).flatMap((r) => [r.label, r.value]),
        ]),
      )
      if (p.write) due.push({ id: u.id, slug: u.slug })
      else if (p.marksOnly) marks.push({ id: u.id, plan: p })
    }

    let journal: Journal | null = null
    const slugs: string[] = []
    for (const d of due) {
      const r = await writeProductRu(payload, d.id, dict, undefined, specLabels)
      if (r.status === 'written') {
        journal ??= await openJournal('ru-auto')
        await journal.add(r.entry)
        res.written++
        if (d.slug) slugs.push(d.slug)
      } else if (r.status === 'uk-changed') {
        log(SCOPE, 'error', `${r.error}; run stopped`)
        res.stopped = true
        break
      } else if (r.status === 'error') {
        res.errors++
        log(SCOPE, 'warn', `product #${d.id}: ${r.error}`)
      }
    }

    if (!res.stopped) {
      for (const m of marks) {
        try {
          if (await writeProductMarks(payload, m.id, m.plan.ruAuto.from, m.plan.ruAuto.to))
            res.marked++
        } catch (err) {
          res.errors++
          log(SCOPE, 'warn', `product #${m.id} marks: ${String(err)}`)
        }
      }
    }

    const upkeep = planDictionaryUpkeep(missing, rows as DictRowWithId[], index)
    for (const c of upkeep.create) {
      try {
        await payload.create({
          collection: 'ru-dictionary',
          data: { term: c.term, published: false, productCount: c.productCount },
          depth: 0,
          overrideAccess: true,
        })
        res.added++
      } catch (err) {
        // A row added meanwhile (unique term) — the next run sees it.
        log(SCOPE, 'warn', `dictionary «${c.term}» not added: ${String(err)}`)
      }
    }
    for (const c of upkeep.recount) {
      await payload.update({
        collection: 'ru-dictionary',
        id: c.id,
        data: { productCount: c.productCount },
        depth: 0,
        overrideAccess: true,
      })
      res.recounted++
    }

    if (res.written) {
      const r = await requestWebRevalidate([TAG.products, ...slugs.map(productTag)])
      if (!r.ok) log(SCOPE, 'warn', `web cache not reset: ${r.reason}`)
    }
    if (res.written || res.marked || res.errors || res.added || res.recounted || res.stopped) {
      log(
        SCOPE,
        'info',
        `written ${res.written}, marks only ${res.marked}, errors ${res.errors}, words added ${res.added}, recounted ${res.recounted}${journal ? `; journal ${journal.file}` : ''}`,
      )
    }
    return res
  })
  if (!run.ok) {
    log(SCOPE, 'info', 'skipped: another ru run (job or apply:ru-products) is in progress')
    return { ...empty, skipped: 'locked' }
  }
  return run.value
}
