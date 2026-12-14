import './load-env'
import './next-script-shim'

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { Pool } from 'pg'
import { getPayload, type Where } from 'payload'

import config from '../src/payload.config'
import { replacePromCodes } from '../src/integrations/prom/code-replace'
import { readWorkbook } from '../src/integrations/prom/xlsx'
import { getSitemapProducts } from '../src/lib/data'
import { getGoogleFeed, getPromFeed } from '../src/lib/data/feeds'
import { buildKeycrmCatalog } from '../src/lib/feeds/keycrm-catalog'
import { buildKeycrmStocks } from '../src/lib/feeds/keycrm-stocks'
import { loadSiteProductRefs } from '../src/lib/feeds/site-products'
import {
  availability,
  IN_STOCK_WHERE,
  type Lifecycle,
  VISIBLE_WHERE,
} from '../src/lib/rules/availability'

/**
 * Regression snapshot for batch 26 (STAGE_IMPORT_ADMIN_26, step 0 п. 18): what
 * the EXISTING products look like to the outside before the import batch, so
 * sessions 26.3–26.5 can prove nothing changed for them.
 *
 *   pnpm regression:snapshot --label before [--out DIR] [--prom-export FILE]
 *   pnpm regression:snapshot --compare DIR_BEFORE DIR_AFTER
 *
 * Snapshot (read-only: nothing is written to the DB, KeyCRM or Prom):
 *   - prom-feed.xml       Prom link document (`getPromFeed`, «нові з» from the feeds global)
 *   - google-feed.xml     Google Merchant document (`getGoogleFeed`)
 *   - keycrm-catalog*.xlsx KeyCRM catalog file, every existing mode: all, first 5
 *   - keycrm-stocks.xlsx  KeyCRM stock file from a Prom export (default: the
 *                         20.11 export in docs/products/private), + prom-codes.xlsx
 *   - availability.jsonl  `availability()` and the stock fields of every product
 *   - in-stock-ids.json   ids by the code's `IN_STOCK_WHERE` (listings)
 *   - visible-ids.json    ids with `status != hidden` (product page, cart, Обране)
 *   - sitemap-products.json product URLs from `getSitemapProducts` (sitemap data)
 *   - manifest.json       commit, time, counts, sha256 of the normalised content
 * Each .xlsx also gets a `.rows.json` (cell values) — the zip itself carries the
 * build time, so files are compared by their rows, feeds without the `date`
 * attribute of the YML header. Run on a COPY of the database (template copy, see
 * the 26.0 report); output goes outside git (default `.regression/` — ignored).
 *
 * Compare: products of the BEFORE snapshot only (new products are expected to
 * differ); every difference is listed for the report to explain.
 */

type AvailRow = {
  id: number
  sku: string
  promId: string | null
  status: string | null
  quantity: number
  inReserve: number
  keycrmOfferId: number | null
  availability: string
}

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')

/** YML header date changes every build — the only volatile part of the document. */
export function normaliseFeed(xml: string): string {
  return xml.replace(/(<yml_catalog\b[^>]*\bdate=")[^"]*(")/, '$1<date>$2')
}

function xlsxRows(file: Buffer): string[][] {
  return readWorkbook(file)[0]?.rows ?? []
}

async function snapshot(): Promise<void> {
  const label = arg('--label') ?? 'snapshot'
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const out = path.resolve(arg('--out') ?? path.join('.regression', `${label}-${stamp}`))
  const promExport = path.resolve(
    arg('--prom-export') ?? 'docs/products/private/export-products-20-11-26_15-30-47.xlsx',
  )
  mkdirSync(out, { recursive: true })

  const payload = await getPayload({ config })
  const pool = (payload.db as unknown as { pool: Pool }).pool
  const hashes: Record<string, string> = {}
  const counts: Record<string, number> = {}

  const saveText = (name: string, text: string, normalised = text) => {
    writeFileSync(path.join(out, name), text)
    hashes[name] = sha(normalised)
  }
  const saveXlsx = (name: string, file: Buffer) => {
    writeFileSync(path.join(out, name), file)
    const rows = JSON.stringify(xlsxRows(file))
    writeFileSync(path.join(out, `${name}.rows.json`), rows)
    hashes[name] = sha(rows)
  }

  // Feeds — the same data functions the /feeds/<platform>/<key>.xml route uses.
  const feeds = (await payload.findGlobal({ slug: 'feeds', depth: 0 })) as unknown as {
    prom?: { newSince?: string | null }
  }
  const newSince = feeds.prom?.newSince ? new Date(feeds.prom.newSince) : null
  const prom = await getPromFeed(newSince)
  saveText('prom-feed.xml', prom.xml, normaliseFeed(prom.xml))
  counts['prom-feed'] = prom.count
  const google = await getGoogleFeed()
  saveText('google-feed.xml', google.xml)
  counts['google-feed'] = google.count

  // KeyCRM files of the «Фіди» page, every existing mode.
  const all = await buildKeycrmCatalog(payload)
  saveXlsx('keycrm-catalog.xlsx', all.file)
  counts['keycrm-catalog'] = all.count
  const first = await buildKeycrmCatalog(payload, { first: 5 })
  saveXlsx('keycrm-catalog-first-5.xlsx', first.file)
  counts['keycrm-catalog-first-5'] = first.count
  if (existsSync(promExport)) {
    const upload = readFileSync(promExport)
    const refs = await loadSiteProductRefs(payload)
    const stocks = buildKeycrmStocks(upload, refs)
    saveXlsx('keycrm-stocks.xlsx', stocks.file)
    counts['keycrm-stocks'] = stocks.lines.length
    const codes = replacePromCodes(upload, refs, {})
    saveXlsx('prom-codes.xlsx', codes.file)
    counts['prom-codes'] = codes.summary.rowsInFile
  } else {
    console.warn(`no Prom export at ${promExport} — stock and code files skipped`)
  }

  // Who is listed and who is reachable: ids by the listing clause (the code's
  // own IN_STOCK_WHERE — it carries any later change), ids the site shows at all
  // (the code's VISIBLE_WHERE: `status != hidden` + life cycle since 26.3),
  // product URLs of the sitemap (the same data function the sitemap renders).
  const ids = async (where: Where): Promise<number[]> => {
    const res = await payload.find({
      collection: 'products',
      where,
      sort: 'id',
      limit: 100000,
      depth: 0,
      pagination: false,
      overrideAccess: true,
      select: {} as never,
    })
    return (res.docs as { id: number }[]).map((d) => d.id)
  }
  const inStock = await ids({ and: [...IN_STOCK_WHERE] } as Where)
  saveText('in-stock-ids.json', JSON.stringify(inStock) + '\n')
  counts['in-stock-ids'] = inStock.length
  const visible = await ids({ and: [...VISIBLE_WHERE] } as Where)
  saveText('visible-ids.json', JSON.stringify(visible) + '\n')
  counts['visible-ids'] = visible.length
  const sitemap = (await getSitemapProducts()).map((p) => `/product/${p.slug}-${p.sku}`)
  saveText('sitemap-products.json', JSON.stringify(sitemap) + '\n')
  counts['sitemap-products'] = sitemap.length

  // availability() of every product.
  const { rows } = await pool.query<{
    id: number
    sku: string
    prom_id: string | null
    status: 'in_stock' | 'sold' | 'hidden' | null
    quantity: string | null
    in_reserve: string | null
    keycrm_offer_id: string | null
    lifecycle: Lifecycle | null
  }>(
    `SELECT id, sku, prom_id, status, quantity, in_reserve, keycrm_offer_id, lifecycle
       FROM products ORDER BY id`,
  )
  const lines = rows.map((r): AvailRow => {
    const quantity = Number(r.quantity ?? 0)
    const inReserve = Number(r.in_reserve ?? 0)
    return {
      id: r.id,
      sku: r.sku,
      promId: r.prom_id,
      status: r.status,
      quantity,
      inReserve,
      keycrmOfferId: r.keycrm_offer_id == null ? null : Number(r.keycrm_offer_id),
      availability: availability({ status: r.status, quantity, inReserve, lifecycle: r.lifecycle }),
    }
  })
  saveText('availability.jsonl', lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
  counts.products = lines.length

  let commit = ''
  try {
    commit = readFileSync('.git/HEAD', 'utf8').trim()
    if (commit.startsWith('ref: ')) commit = readFileSync(`.git/${commit.slice(5)}`, 'utf8').trim()
  } catch {
    commit = 'unknown'
  }
  const manifest = {
    label,
    takenAt: new Date().toISOString(),
    commit,
    database: (process.env.DATABASE_URL ?? '').replace(/\/\/[^@]*@/, '//***@'),
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? null,
    promNewSince: newSince?.toISOString() ?? null,
    promExport: existsSync(promExport) ? path.basename(promExport) : null,
    counts,
    sha256: hashes,
  }
  writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  console.log(`snapshot → ${out}`)
  console.log(JSON.stringify({ counts, commit }, null, 2))
}

// ---------------------------------------------------------------- compare

const readJsonl = (file: string): AvailRow[] =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as AvailRow)

/** Rows (by «Артикул» or the first column) that differ, for products of BEFORE. */
function diffRows(a: string[][], b: string[][], keep: Set<string>): string[] {
  const key = (header: string[]) => Math.max(0, header.indexOf('Артикул'))
  const index = (rows: string[][]) => {
    const k = key(rows[0] ?? [])
    return new Map(rows.slice(1).map((r) => [r[k] ?? '', JSON.stringify(r)]))
  }
  const out: string[] = []
  if (JSON.stringify(a[0]) !== JSON.stringify(b[0])) out.push('header changed')
  const ia = index(a)
  const ib = index(b)
  for (const [sku, row] of ia) {
    if (!ib.has(sku)) out.push(`${sku}: gone`)
    else if (ib.get(sku) !== row) out.push(`${sku}: changed`)
  }
  for (const sku of ib.keys())
    if (!ia.has(sku)) out.push(`${sku}: added${keep.has(sku) ? '' : ' (not an existing product)'}`)
  return out
}

/**
 * Items of a feed by sku: Prom `<offer id="…">…</offer>`, Google
 * `<item>…<g:id>…</g:id>…</item>`; `head` — the document without its items.
 */
export function feedItems(xml: string): { head: string; items: Map<string, string> } {
  const items = new Map<string, string>()
  const re =
    /<offer\b[^>]*\bid="([^"]*)"[\s\S]*?<\/offer>|<item>[\s\S]*?<g:id>([^<]*)<\/g:id>[\s\S]*?<\/item>/g
  const head = xml.replace(re, (m: string, promId?: string, googleId?: string) => {
    items.set(promId ?? googleId ?? '', m)
    return ''
  })
  return { head, items }
}

function compare(dirA: string, dirB: string): void {
  const A = path.resolve(dirA)
  const B = path.resolve(dirB)
  const report: string[] = []
  let differences = 0

  const before = readJsonl(path.join(A, 'availability.jsonl'))
  const after = new Map(readJsonl(path.join(B, 'availability.jsonl')).map((r) => [r.id, r]))
  const oldSkus = new Set(before.map((r) => r.sku))
  const avail: string[] = []
  for (const r of before) {
    const n = after.get(r.id)
    if (!n) avail.push(`${r.sku} (#${r.id}): missing after`)
    else if (JSON.stringify(n) !== JSON.stringify(r))
      avail.push(`${r.sku} (#${r.id}): ${JSON.stringify(r)} → ${JSON.stringify(n)}`)
  }
  report.push(
    `availability: ${before.length} existing products, ${avail.length} differ, ${after.size - before.length} new (ignored)`,
  )
  report.push(...avail.slice(0, 50).map((l) => `  ${l}`))
  differences += avail.length

  // Id lists: membership of the BEFORE products must not change.
  const oldIds = new Set(before.map((r) => r.id))
  for (const f of ['in-stock-ids.json', 'visible-ids.json']) {
    if (!existsSync(path.join(A, f))) continue
    const a = new Set(JSON.parse(readFileSync(path.join(A, f), 'utf8')) as number[])
    const b = new Set(
      existsSync(path.join(B, f))
        ? (JSON.parse(readFileSync(path.join(B, f), 'utf8')) as number[])
        : [],
    )
    const d: string[] = []
    for (const id of oldIds) {
      if (a.has(id) && !b.has(id)) d.push(`#${id}: gone`)
      if (!a.has(id) && b.has(id)) d.push(`#${id}: added`)
    }
    const added = [...b].filter((id) => !oldIds.has(id))
    differences += d.length
    report.push(
      `${f}: ${d.length} existing product(s) differ; new products listed: ${added.length}${added.length ? ` (${added.slice(0, 20).join(', ')})` : ''}`,
    )
    report.push(...d.slice(0, 50).map((l) => `  ${l}`))
  }
  if (existsSync(path.join(A, 'sitemap-products.json'))) {
    const a = new Set(
      JSON.parse(readFileSync(path.join(A, 'sitemap-products.json'), 'utf8')) as string[],
    )
    const b = new Set(
      existsSync(path.join(B, 'sitemap-products.json'))
        ? (JSON.parse(readFileSync(path.join(B, 'sitemap-products.json'), 'utf8')) as string[])
        : [],
    )
    const skuOf = (u: string) => u.slice(u.lastIndexOf('-', u.lastIndexOf('-') - 1) + 1)
    const isOld = (u: string) => oldSkus.has(skuOf(u))
    const d: string[] = []
    for (const u of a) if (!b.has(u)) d.push(`${u}: gone`)
    const added = [...b].filter((u) => !a.has(u))
    for (const u of added) if (isOld(u)) d.push(`${u}: added`)
    const fresh = added.filter((u) => !isOld(u))
    differences += d.length
    report.push(
      `sitemap-products.json: ${d.length} existing product URL(s) differ; new products listed: ${fresh.length}${fresh.length ? ` (${fresh.slice(0, 20).map(skuOf).join(', ')})` : ''}`,
    )
    report.push(...d.slice(0, 50).map((l) => `  ${l}`))
  }

  const files = readdirSync(A).filter((f) => /\.(xml|xlsx)$/.test(f))
  for (const f of files) {
    if (!existsSync(path.join(B, f))) {
      report.push(`${f}: missing in AFTER`)
      differences += 1
      continue
    }
    if (f.endsWith('.xml')) {
      const a = normaliseFeed(readFileSync(path.join(A, f), 'utf8'))
      const b = normaliseFeed(readFileSync(path.join(B, f), 'utf8'))
      if (a === b) {
        report.push(`${f}: identical`)
        continue
      }
      const ia = feedItems(a)
      const ib = feedItems(b)
      const d: string[] = []
      if (ia.head !== ib.head) d.push('document header changed')
      for (const [sku, item] of ia.items) {
        if (!ib.items.has(sku)) d.push(`${sku}: gone`)
        else if (ib.items.get(sku) !== item) d.push(`${sku}: changed`)
      }
      for (const sku of ib.items.keys())
        if (!ia.items.has(sku))
          d.push(`${sku}: added${oldSkus.has(sku) ? '' : ' (not an existing product)'}`)
      differences += d.length || 1
      report.push(`${f}: ${d.length} item(s) differ, items ${ia.items.size} → ${ib.items.size}`)
      report.push(...d.slice(0, 50).map((l) => `  ${l}`))
    } else {
      const a = JSON.parse(readFileSync(path.join(A, `${f}.rows.json`), 'utf8')) as string[][]
      const b = JSON.parse(readFileSync(path.join(B, `${f}.rows.json`), 'utf8')) as string[][]
      const d = diffRows(a, b, oldSkus)
      const extra = b.length - a.length
      if (!d.length && extra === 0) report.push(`${f}: identical rows`)
      else {
        differences += d.length || 1
        report.push(`${f}: ${d.length} rows differ, rows ${a.length} → ${b.length}`)
        report.push(...d.slice(0, 50).map((l) => `  ${l}`))
      }
    }
  }
  console.log(report.join('\n'))
  console.log(
    differences
      ? `\n${differences} difference(s) — explain each in the report`
      : '\nno differences',
  )
}

async function main() {
  const i = process.argv.indexOf('--compare')
  if (i >= 0) {
    const [a, b] = [process.argv[i + 1], process.argv[i + 2]]
    if (!a || !b) throw new Error('usage: --compare DIR_BEFORE DIR_AFTER')
    compare(a, b)
  } else {
    await snapshot()
  }
  process.exit(0)
}

main().catch((e) => {
  console.error(e instanceof Error ? (e.stack ?? e.message) : e)
  process.exit(1)
})
