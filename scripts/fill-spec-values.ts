import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { getPayload } from 'payload'

import {
  deriveFor,
  planSpecValues,
  type SpecKind,
  type TemplateSpec,
} from '../src/lib/spec-values/derive'
import config from '../src/payload.config'

/**
 * `pnpm fill:spec-values [--write]` — category characteristics (`specValues`)
 * of the existing disks, tires and assembled engines, from the name and the
 * Prom «Додатково» rows (docs/stages/STAGE_SPEC_VALUES_PROMPT.md, rules in
 * src/lib/spec-values/derive.ts). Which part types: those the category
 * template requires the key for («PCD» → disks, «Розмір шини» → tires,
 * «Код двигуна» → assembled engines). Only empty keys are filled; a value
 * someone entered is never changed (a different one is printed). Doubtful
 * values are not written — they are printed with the sku for the manager.
 * Default is a dry run; `--write` writes; a repeated run changes nothing.
 * Drops the web cache at the end. Run it in the worker container.
 */

const KIND_BY_KEY: Record<string, SpecKind> = {
  pcd: 'disk',
  tireSize: 'tire',
  engineCode: 'engine',
}

type Rel = number | { id: number } | null | undefined
const idOf = (v: Rel): number | null => (v == null ? null : typeof v === 'object' ? v.id : v)

async function run(): Promise<void> {
  const write = process.argv.includes('--write')
  const payload = await getPayload({ config })
  const log = (m: string) => payload.logger.info(`[fill:spec-values] ${m}`)

  // Part type → kind + its category's template (uk names = the row labels).
  const cats = await payload.find({
    collection: 'categories',
    locale: 'uk',
    depth: 0,
    limit: 0,
    pagination: false,
  })
  const byType = new Map<number, { kind: SpecKind; categoryId: number; template: TemplateSpec[] }>()
  for (const c of cats.docs) {
    const template = (c.specTemplate ?? []).map((s) => ({ key: s.key, name: s.name }))
    for (const s of c.specTemplate ?? []) {
      const kind = KIND_BY_KEY[s.key]
      if (!kind) continue
      for (const t of s.requiredForTypes ?? []) {
        const id = idOf(t as Rel)
        if (id != null) byType.set(id, { kind, categoryId: c.id, template })
      }
    }
  }
  if (!byType.size) {
    log('no category template requires pcd / tireSize / engineCode for a part type — nothing to do')
    return
  }

  const products = await payload.find({
    collection: 'products',
    where: { partType: { in: [...byType.keys()] } },
    locale: 'uk',
    depth: 0,
    limit: 0,
    pagination: false,
    sort: 'sku',
    select: {
      sku: true,
      name: true,
      partType: true,
      category: true,
      specs: true,
      specValues: true,
      status: true,
    },
  })

  const counts = { add: 0, same: 0, kept: 0, manual: 0 }
  const manual: string[] = []
  const writes: { sku: string; id: number; rows: unknown }[] = []
  for (const p of products.docs) {
    const t = byType.get(idOf(p.partType as Rel) ?? -1)
    if (!t) continue
    const tag = `${p.sku} (${p.status})`
    if (idOf(p.category as Rel) !== t.categoryId) {
      manual.push(`${tag} «${p.name}»: категорія товару не та, де шаблон — не заповнено`)
      counts.manual++
      continue
    }
    const derived = deriveFor(
      t.kind,
      p.name,
      (p.specs ?? []).map((s) => ({ label: s.label, value: s.value })),
    )
    const plan = planSpecValues(p.specValues ?? [], derived, t.template)
    const added = Object.entries(plan.added).map(([k, v]) => `${k}=${v}`)
    if (added.length) {
      log(`→ ${tag}: ${added.join(', ')}`)
      counts.add++
      writes.push({ sku: p.sku, id: p.id, rows: plan.next })
    } else if (plan.same.length) counts.same++
    for (const k of plan.kept) {
      log(`= ${tag}: ${k.key} «${k.current}» заповнено вручну, не змінюю (з назви: ${k.derived})`)
      counts.kept++
    }
    if (plan.doubts.length) {
      manual.push(`${tag} «${p.name.trim()}»: ${plan.doubts.map((d) => d.text).join('; ')}`)
      counts.manual++
    }
  }

  log(
    `plan: ${counts.add} product(s) to fill, ${counts.same} already filled, ` +
      `${counts.kept} hand value(s) kept, ${counts.manual} for the manager`,
  )
  if (manual.length) {
    log('for the manager (not written — fill in the admin, «Характеристики категорії»):')
    for (const m of manual) log(`  ! ${m}`)
  }
  if (!write) {
    log('dry run: nothing written. Re-run with --write to apply.')
    return
  }
  for (const w of writes) {
    // uk only: ru labels fall back to uk; existing rows keep their ids (and ru).
    await payload.update({
      collection: 'products',
      id: w.id,
      locale: 'uk',
      depth: 0,
      data: { specValues: w.rows as never },
    })
    log(`written: ${w.sku}`)
  }
  log(`done: ${writes.length} write(s)`)
  if (writes.length) await revalidateWebAfterScript('fill:spec-values')
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
