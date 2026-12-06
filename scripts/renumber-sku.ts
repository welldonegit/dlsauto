import './load-env'
import { revalidateWebAfterScript } from './revalidate-web'

import { readFileSync, writeFileSync, existsSync } from 'fs'

import { getPayload } from 'payload'

import { MODELS } from './seed/catalog-reference'

import config from '../src/payload.config'
import {
  formatSku,
  mergePreviousSkus,
  SKU_PREFIX_TD,
  SKU_PREFIX_UNI,
  skuPrefixFor,
} from '../src/lib/rules'
import {
  mergeRenumberRows,
  parseSkuMap,
  serializeSkuMap,
  type SkuMapRow,
} from '../src/integrations/prom/sku-map'
import { readWorkbook } from '../src/integrations/prom/xlsx'

/**
 * Renumber every product to the model-based article scheme (owner 02.12,
 * docs/products/SKU_PREFIXES.md, Step 2).
 *
 *   pnpm renumber:sku           — dry run: report only, no DB writes, no files
 *   pnpm renumber:sku --write   — set model prefixes, renumber products, write maps
 *
 * SKU = <prefix>-<4 digits>. Prefix from the model (`models.skuPrefix`); tyres/
 * disks → TD, no model → UNI. Order within a prefix is stable (createdAt, then
 * id), so a re-run assigns identical numbers and changes nothing. The old SKU is
 * pushed into `previousSkus` by the product beforeChange hook, so the former
 * /product/<slug>-<oldSku> URL 301s to the new one (Stage 8a).
 *
 * Also rewrites two maps in docs/products/private/:
 *   prom-sku-map.csv   — promId, prom_code, temp_sku, new_sku
 *   client-sku-map.csv — old_article, new_sku, name  (for the client's v4 table,
 *                        numbered AFTER the Prom products in each prefix)
 */

const WRITE = process.argv.includes('--write')
const PROM_MAP = 'docs/products/private/prom-sku-map.csv'
const CLIENT_TABLE = 'docs/products/private/DLSAuto_tovary_shablon_v4.xlsx'
const CLIENT_MAP_OUT = 'docs/products/private/client-sku-map.csv'

// Helper sheets in the client template that carry no product rows.
const CLIENT_HELPER_SHEETS = new Set(['Як заповнювати', 'Моделі', 'Приклад', 'lists'])
const CLIENT_TIRES_SHEET = 'Шини та диски'

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
const log = (s: string) => console.log(s)

/** Resolve one free-text string to a reference model (mirrors the import matcher). */
function matchModel(text: string): (typeof MODELS)[number] | null {
  const a = text.toLowerCase().trim()
  if (!a) return null
  const pick = (cands: typeof MODELS) =>
    cands.length === 1
      ? cands[0]
      : (cands.find((m) => m.gen && a.includes(m.gen.toLowerCase())) ??
        cands.find((m) => m.from && a.includes(String(m.from))) ??
        cands[0])
  return (
    pick(
      MODELS.filter((m) => a.includes(m.name.toLowerCase()) && a.includes(m.brand.toLowerCase())),
    ) ??
    pick(MODELS.filter((m) => a.includes(m.name.toLowerCase()))) ??
    null
  )
}

/**
 * Pick a client row's model prefix (owner 02.12): use «Авто» when filled; when it
 * is empty, take the first «Також підходить на» model, else fall back to the
 * product name; nothing resolves → UNI.
 */
function clientPrefix(
  auto: string,
  alsoFits: string,
  name: string,
): { prefix: string; modelSlug: string | null } {
  const alsoFirst = alsoFits.split(';')[0] ?? ''
  const chosen = auto.trim() ? matchModel(auto) : (matchModel(alsoFirst) ?? matchModel(name))
  return chosen
    ? { prefix: chosen.skuPrefix, modelSlug: chosen.slug }
    : { prefix: SKU_PREFIX_UNI, modelSlug: null }
}

const TMP_PREFIX = 'RENUM-TMP-'

/**
 * Write the new SKUs without tripping the unique sku index: one-by-one updates
 * collide as soon as numbers shift (a product's target is still held by the
 * next one). A product moves once its target is free, so chains are walked from
 * their free end; a cycle (generation swaps between prefixes) is broken by
 * parking one product on a temporary code, later dropped from its previousSkus.
 * previousSkus is sent explicitly, so every old article is kept (§5 301s).
 * Returns how many products were parked.
 */
async function applySkus(
  rows: { id: number; sku: string; prev: string[] }[],
  newSkuById: Map<number, string>,
): Promise<number> {
  const payload = await getPayload({ config })
  const cur = new Map(rows.map((r) => [r.id, r.sku]))
  const prev = new Map(rows.map((r) => [r.id, r.prev]))
  const holder = new Map(rows.map((r) => [r.sku, r.id]))
  const move = async (id: number, sku: string) => {
    const from = cur.get(id) as string
    const nextPrev = mergePreviousSkus(prev.get(id), from, sku)
    await payload.update({
      collection: 'products',
      id,
      depth: 0,
      data: { sku, previousSkus: nextPrev },
    })
    holder.delete(from)
    holder.set(sku, id)
    cur.set(id, sku)
    prev.set(id, nextPrev)
  }
  const parked = new Set<number>()
  let pending = rows.filter((r) => newSkuById.get(r.id) !== r.sku).map((r) => r.id)
  while (pending.length) {
    const blocked: number[] = []
    for (const id of pending) {
      const target = newSkuById.get(id) as string
      const h = holder.get(target)
      if (h != null && h !== id) blocked.push(id)
      else await move(id, target)
    }
    if (blocked.length && blocked.length === pending.length) {
      parked.add(blocked[0])
      await move(blocked[0], `${TMP_PREFIX}${blocked[0]}`)
    }
    pending = blocked
  }
  for (const id of parked) {
    await payload.update({
      collection: 'products',
      id,
      depth: 0,
      data: { previousSkus: (prev.get(id) ?? []).filter((s) => !s.startsWith(TMP_PREFIX)) },
    })
  }
  return parked.size
}

async function main() {
  const payload = await getPayload({ config })

  // ---- A. backfill model.skuPrefix from the reference ----------------------
  const prefBySlug = new Map(MODELS.map((m) => [m.slug, m.skuPrefix]))
  const models = await payload.find({
    collection: 'models',
    limit: 1000,
    depth: 0,
    pagination: false,
  })
  const modelPrefixById = new Map<number, string>()
  let prefixUpdates = 0
  for (const m of models.docs) {
    const want = prefBySlug.get(m.slug as string)
    if (!want) {
      log(`⚠ model «${m.slug}» has no reference prefix — skipped`)
      continue
    }
    modelPrefixById.set(m.id as number, want)
    if (m.skuPrefix !== want) {
      prefixUpdates++
      if (WRITE) await payload.update({ collection: 'models', id: m.id, data: { skuPrefix: want } })
    }
  }
  log(
    `A. model prefixes: ${modelPrefixById.size} mapped, ${prefixUpdates} ${WRITE ? 'updated' : 'to update'}`,
  )

  // ---- B. renumber products ------------------------------------------------
  const cats = await payload.find({
    collection: 'categories',
    limit: 1000,
    depth: 0,
    pagination: false,
  })
  const catSlugById = new Map(cats.docs.map((c) => [c.id as number, c.slug as string]))

  const prods = await payload.find({
    collection: 'products',
    limit: 100000,
    depth: 0,
    pagination: false,
  })
  type Row = {
    id: number
    createdAt: string
    sku: string
    promId: string | null
    prefix: string
    prev: string[]
  }
  const rows: Row[] = prods.docs.map((p) => {
    const catId = (typeof p.category === 'object' && p.category ? p.category.id : p.category) as
      number | null
    const mdlId = (typeof p.model === 'object' && p.model ? p.model.id : p.model) as number | null
    const prefix = skuPrefixFor({
      categorySlug: catId != null ? catSlugById.get(catId) : null,
      modelPrefix: mdlId != null ? (modelPrefixById.get(mdlId) ?? null) : null,
    })
    return {
      id: p.id as number,
      createdAt: String(p.createdAt),
      sku: p.sku as string,
      promId: (p.promId as string) ?? null,
      prefix,
      prev: Array.isArray(p.previousSkus) ? (p.previousSkus as string[]) : [],
    }
  })

  const byPrefix = new Map<string, Row[]>()
  for (const r of rows)
    (byPrefix.get(r.prefix) ?? byPrefix.set(r.prefix, []).get(r.prefix)!).push(r)

  const newSkuById = new Map<number, string>()
  const nextSeq = new Map<string, number>() // prefix → next free number (after Prom)
  let changed = 0
  for (const [prefix, group] of [...byPrefix.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    group.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id)
    let seq = 0
    for (const r of group) {
      seq++
      const newSku = formatSku(prefix, seq)
      newSkuById.set(r.id, newSku)
      if (r.sku !== newSku) changed++
    }
    nextSeq.set(prefix, seq + 1)
  }
  const parked = WRITE ? await applySkus(rows, newSkuById) : 0
  const prefixCounts = [...byPrefix.entries()].map(([p, g]) => `${p}:${g.length}`).sort()
  log(
    `B. products: ${rows.length} total, ${byPrefix.size} prefixes, ${changed} ${WRITE ? 'renumbered' : 'to renumber'}` +
      (parked ? ` (${parked} parked on a temporary code to break cycles)` : ''),
  )
  log(`   ${prefixCounts.join('  ')}`)

  // ---- C. prom-sku-map.csv (promId → prom_code → temp_sku → new_sku) -------
  // Unified schema shared with import:prom; PRESERVE prom_code/temp_sku written by
  // import so renumbering never erases the Prom codes (owner 02.12).
  const promMeta = existsSync(PROM_MAP)
    ? parseSkuMap(readFileSync(PROM_MAP, 'utf8'))
    : new Map<string, SkuMapRow>()
  const promRows = mergeRenumberRows(
    promMeta,
    rows.map((r) => ({ promId: r.promId ?? '', sku: r.sku, newSku: newSkuById.get(r.id) ?? '' })),
  )
  promRows.sort((a, b) => a.promId.localeCompare(b.promId))
  log(`C. prom-sku-map: ${promRows.length} rows ${WRITE ? 'written' : '(dry)'}`)
  if (WRITE) writeFileSync(PROM_MAP, serializeSkuMap(promRows))

  // ---- D. client v4 table → client-sku-map.csv -----------------------------
  const clientOut = ['﻿old_article,new_sku,name']
  const clientStats = { total: 0, uni: 0, td: 0, byModel: 0 }
  if (existsSync(CLIENT_TABLE)) {
    const sheets = readWorkbook(readFileSync(CLIENT_TABLE))
    for (const sheet of sheets) {
      if (CLIENT_HELPER_SHEETS.has(sheet.name)) continue
      const hdrIdx = sheet.rows.findIndex((r) => (r[0] ?? '').trim() === 'Артикул')
      if (hdrIdx < 0) continue
      for (const row of sheet.rows.slice(hdrIdx + 1)) {
        const article = (row[0] ?? '').trim()
        const name = (row[1] ?? '').trim()
        const auto = (row[2] ?? '').trim()
        const alsoFits = (row[8] ?? '').trim()
        if (!article || !name) continue // blank template row
        clientStats.total++
        let prefix: string
        if (sheet.name === CLIENT_TIRES_SHEET) {
          prefix = SKU_PREFIX_TD
          clientStats.td++
        } else {
          const res = clientPrefix(auto, alsoFits, name)
          prefix = res.prefix
          if (res.modelSlug) clientStats.byModel++
          else clientStats.uni++
        }
        const seq = nextSeq.get(prefix) ?? 1
        nextSeq.set(prefix, seq + 1)
        clientOut.push([article, formatSku(prefix, seq), name].map(csvCell).join(','))
      }
    }
    log(
      `D. client v4: ${clientStats.total} rows (${clientStats.byModel} by model, ` +
        `${clientStats.td} TD, ${clientStats.uni} UNI) ${WRITE ? 'written' : '(dry)'}`,
    )
    if (WRITE) writeFileSync(CLIENT_MAP_OUT, clientOut.join('\n') + '\n')
  } else {
    log(`D. client table ${CLIENT_TABLE} not found — skipped`)
  }

  log(WRITE ? '\n✓ written' : '\n(dry run — pass --write to apply)')
  if (WRITE) await revalidateWebAfterScript('renumber:sku')
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
