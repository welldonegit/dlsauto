import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { readFileSync } from 'fs'
import path from 'path'

import { getPayload } from 'payload'

import { MODELS } from './seed/catalog-reference'

import config from '../src/payload.config'
import { hidesUntilReview } from '../src/lib/rules'
import {
  GROUP_MODEL,
  resolveModel,
  SIZE_MATCHED_TYPES,
  yearsIn,
  type ModelLite,
  type ModelResolution,
} from '../src/integrations/prom/model'
import {
  charValue,
  parseExportRow,
  parseMarkupRow,
  type ExportRow,
} from '../src/integrations/prom/parse'
import { readWorkbook } from '../src/integrations/prom/xlsx'

/**
 * Re-resolve the model of imported products by the generation rule of 03.12
 * (Р79, STAGE_MODEL_GEN_FIX §2): the name's body index / twin / year span beats
 * the Prom group and a single boundary year.
 *
 *   pnpm fix:model-gen           — dry run: what would change
 *   pnpm fix:model-gen --write   — apply
 *
 * Idempotent and safe for manual edits: a product is changed only when its
 * current model + alsoFits are exactly what the OLD rule gives for its Prom row
 * (i.e. nobody touched them after the import). Current = new rule → unchanged;
 * neither → manual edit, left alone and listed. Mixed signs keep the model and
 * add the review reason «model» (the product is then hidden, as the import does).
 * SKUs are not touched here — run `pnpm renumber:sku --write` afterwards.
 */

const EXPORT_DEFAULT = 'docs/products/private/export-products-20-11-26_15-30-47.xlsx'
const MARKUP_DEFAULT = 'docs/products/DLSAuto_prom_rozmitka.xlsx'
const WRITE = process.argv.includes('--write')

// ---- frozen copy of the pre-03.12 rule (only to recognise untouched products) --
function legacyGenByYear(cands: ModelLite[], name: string): ModelLite | null {
  for (const y of yearsIn(name)) {
    const hit = cands.find((m) => m.from != null && y >= m.from && y <= (m.to ?? 9999))
    if (hit) return hit
  }
  return null
}

function legacyResolve(
  group: string,
  name: string,
  compat: string,
  models: ModelLite[],
  partTypeName: string,
): ModelResolution {
  const mapped = GROUP_MODEL[group.trim()]
  if (mapped) {
    const names = mapped.map((s) => models.find((m) => m.slug === s)?.name)
    if (mapped.length > 1 && names.every((n) => n && n === names[0])) {
      const cands = mapped.map((s) => models.find((m) => m.slug === s)) as ModelLite[]
      const lower = name.toLowerCase()
      const hits = cands.filter((m) => m.gen && lower.includes(m.gen.toLowerCase()))
      if (hits.length === 1) return { modelSlug: hits[0].slug, alsoFitsSlugs: [], reasons: [] }
      const ys = yearsIn(name)
      if (ys.length) {
        const lo = Math.min(...ys)
        const hi = Math.max(...ys)
        const within = cands.find(
          (m) => m.from != null && lo >= m.from - 1 && hi <= (m.to ?? 9999) + 1,
        )
        if (within) return { modelSlug: within.slug, alsoFitsSlugs: [], reasons: [] }
      }
    }
    return { modelSlug: mapped[0], alsoFitsSlugs: mapped.slice(1), reasons: [] }
  }
  if (SIZE_MATCHED_TYPES.has(partTypeName))
    return { modelSlug: null, alsoFitsSlugs: [], reasons: [] }
  const groups = compat
    .split('|')
    .map((t) => t.trim())
    .filter(Boolean)
    .map((tok) => {
      const low = tok.toLowerCase()
      return models.filter(
        (m) => low.includes(m.name.toLowerCase()) || m.name.toLowerCase().includes(low),
      )
    })
  const flat = groups.flat()
  if (!flat.length) return { modelSlug: null, alsoFitsSlugs: [], reasons: ['model'] }
  const first = groups.find((c) => c.length > 0) ?? []
  let primary: ModelLite | null = null
  if (first.length === 1) primary = first[0]
  else if (first.length > 1) primary = legacyGenByYear(first, name) ?? first[0]
  return {
    modelSlug: primary?.slug ?? null,
    alsoFitsSlugs: [...new Set(flat.filter((m) => m.slug !== primary?.slug).map((m) => m.slug))],
    reasons: ['model'],
  }
}
// ------------------------------------------------------------------------------

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join()

async function main() {
  const exportPath =
    process.argv.find((a) => a.endsWith('.xlsx') && a.includes('export')) ?? EXPORT_DEFAULT
  const markupPath =
    process.argv.find((a) => a.endsWith('.xlsx') && a.includes('rozmitka')) ?? MARKUP_DEFAULT
  const exportSheet = readWorkbook(readFileSync(path.resolve(exportPath)))[0]
  const markupSheet = readWorkbook(readFileSync(path.resolve(markupPath)))[0]
  const rows = new Map<string, ExportRow>()
  for (const r of exportSheet.rows.slice(1)) {
    const row = parseExportRow(r)
    if (row.promId) rows.set(row.promId, row)
  }
  const types = new Map<string, string>()
  for (const r of markupSheet.rows.slice(1)) {
    const m = parseMarkupRow(r)
    if (m.promId) types.set(m.promId, m.type)
  }

  const payload = await getPayload({ config })
  const models = await payload.find({
    collection: 'models',
    limit: 1000,
    depth: 0,
    pagination: false,
  })
  const slugById = new Map(models.docs.map((m) => [m.id as number, m.slug as string]))
  const idBySlug = new Map(models.docs.map((m) => [m.slug as string, m.id as number]))
  const prods = await payload.find({
    collection: 'products',
    where: { promId: { exists: true } },
    limit: 100000,
    depth: 0,
    pagination: false,
  })

  const idOf = (rel: unknown): number | null =>
    rel == null
      ? null
      : typeof rel === 'object'
        ? ((rel as { id: number }).id ?? null)
        : (rel as number)

  let unchanged = 0
  let noRow = 0
  const changes: string[] = []
  const manual: string[] = []
  for (const p of prods.docs) {
    const ex = rows.get(p.promId as string)
    if (!ex) {
      noRow++
      continue
    }
    const args = [ex.group, ex.nameUk, charValue(ex, 'Сумісність з моделлю'), MODELS] as const
    const type = types.get(ex.promId) ?? ''
    const next = resolveModel(...args, type, ex.nameRu)
    const old = legacyResolve(...args, type)
    const curModelId = idOf(p.model)
    const cur = {
      model: curModelId != null ? (slugById.get(curModelId) ?? null) : null,
      also: (Array.isArray(p.alsoFits) ? p.alsoFits : [])
        .map(idOf)
        .filter((x): x is number => x != null)
        .map((id) => slugById.get(id) ?? String(id)),
    }
    const reasons = (Array.isArray(p.reviewReasons) ? p.reviewReasons : []) as string[]
    const wantModelReason = next.reasons.includes('model')
    const reasonsOk = !wantModelReason || reasons.includes('model')
    const isNext = cur.model === next.modelSlug && sameSet(cur.also, next.alsoFitsSlugs)
    if (isNext && reasonsOk) {
      unchanged++
      continue
    }
    const isOld = cur.model === old.modelSlug && sameSet(cur.also, old.alsoFitsSlugs)
    if (!isNext && !isOld) {
      manual.push(`${p.sku}\t${cur.model ?? '—'}\t(нове правило: ${next.modelSlug ?? '—'})`)
      continue
    }
    const newReasons =
      wantModelReason && !reasons.includes('model') ? [...reasons, 'model'] : reasons
    const hide = hidesUntilReview(newReasons) && p.status !== 'hidden'
    changes.push(
      `${p.sku}\t${cur.model ?? '—'} → ${next.modelSlug ?? '—'}\talsoFits [${cur.also.join(', ')}] → [${next.alsoFitsSlugs.join(', ')}]` +
        (newReasons !== reasons ? '\t+model' : '') +
        (hide ? '\t→ hidden' : ''),
    )
    if (WRITE) {
      await payload.update({
        collection: 'products',
        id: p.id as number,
        depth: 0,
        data: {
          model: next.modelSlug ? (idBySlug.get(next.modelSlug) ?? null) : null,
          alsoFits: next.alsoFitsSlugs
            .map((s) => idBySlug.get(s))
            .filter((x): x is number => x != null),
          ...(newReasons !== reasons ? { reviewReasons: newReasons, needsReview: true } : {}),
          ...(hide ? { status: 'hidden' } : {}),
        } as never,
      })
    }
  }

  console.log(`products with promId: ${prods.docs.length}; not in export: ${noRow}`)
  console.log(`unchanged: ${unchanged}; ${WRITE ? 'changed' : 'to change'}: ${changes.length}`)
  console.log(changes.join('\n'))
  console.log(`manual edits left alone: ${manual.length}`)
  if (manual.length) console.log(manual.join('\n'))
  if (WRITE && changes.length) await revalidateWebAfterScript('fix:model-gen')
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
