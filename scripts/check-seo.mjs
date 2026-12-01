/**
 * SEO audit (Stage 8b §5 + Stage 8a §7). Enumerates every indexable page type
 * across the FULL catalog from the public REST API, fetches each uk page off the
 * RUNNING prod server, and asserts:
 *   • HTTP 200 + <title> present and ≤ 60 chars;
 *   • <meta name="description"> present and ≤ 160 chars;
 *   • a <link rel="canonical"> pointing at the page's own clean URL;
 *   • an hreflang set with uk + ru + x-default (Stage 8a §7);
 *   • no two indexable pages share the same title (exceptions listed below);
 *   • exactly one <h1> per page (Stage 8b §2);
 *   • every <script type="application/ld+json"> block parses as JSON.
 * Plus, once over the whole run (Stage 8a §7):
 *   • a sample of non-existent URLs (uk + ru) return 404;
 *   • a paginated listing's ?page=2 is 200 with its own ?page=2 canonical;
 *   • the sitemap shards are valid XML, carry hreflang, and their URL set matches
 *     the set of published/indexable entities exactly.
 *
 *   BASE_URL=http://localhost:3000 node scripts/check-seo.mjs
 *
 * Needs the prod standalone server (HOSTNAME=::) and a seeded/imported DB — like
 * check-revalidation.mjs it is NOT in `pnpm test` (CI has no DB/server). Only uk
 * URLs are crawled: ru lives at /ru as an hreflang alternate, not a duplicate.
 */
const BASE = process.env.BASE_URL || 'http://localhost:3000'
const TITLE_MAX = 60
const DESC_MAX = 160

// Titles that may legitimately repeat (none expected today; keep the list explicit).
const TITLE_EXCEPTIONS = new Set([])

const api = async (path) => (await fetch(`${BASE}${path}`)).json()

function decode(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(?:39|x27);/g, "'")
    .replace(/&#x2F;/g, '/')
    .replace(/&#x(?<h>[0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(?<d>\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
}

/** Normalize a URL/path for comparison: absolute → path, strip trailing slash. */
function normPath(url) {
  let p = url.startsWith('http') ? new URL(url).pathname + new URL(url).search : url
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1)
  return p
}

function extract(html) {
  const title = decode((html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').trim())
  const desc = decode(
    (html.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/)?.[1] ?? '').trim(),
  )
  const canonical = html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]*)"/i)?.[1] ?? ''
  // Next renders the JSX `hrefLang` attribute with a capital L — match case-insensitively.
  const hreflang = [...html.matchAll(/<link[^>]+rel="alternate"[^>]+hreflang="([^"]*)"/gi)].map(
    (m) => m[1],
  )
  const ld = [
    ...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g),
  ].map((m) => m[1])
  const h1 = (html.match(/<h1[\s>]/g) ?? []).length
  return { title, desc, canonical, hreflang, ld, h1 }
}

/** The set of indexable entities — the single source for both the crawl and the
 *  sitemap reconciliation. Mirrors src/app/sitemap.ts exactly. */
async function indexableData() {
  const [cats, brands, models, products, pages] = await Promise.all([
    api('/api/categories?where[published][equals]=true&limit=500&depth=0'),
    api('/api/brands?where[published][equals]=true&limit=500&depth=0'),
    api('/api/models?where[published][equals]=true&limit=5000&depth=1'),
    api(
      '/api/products?where[status][not_equals]=hidden&where[needsReview][not_equals]=true&limit=100000&depth=0',
    ),
    api('/api/pages?where[published][equals]=true&limit=500&depth=0'),
  ])
  const RESERVED = new Set(['home', '404'])
  const paths = ['/', '/catalog']
  for (const c of cats.docs ?? []) if (c.slug) paths.push(`/catalog/${c.slug}`)
  for (const b of brands.docs ?? []) if (b.slug) paths.push(`/brand/${b.slug}`)
  const brandOfModel = new Map()
  for (const m of models.docs ?? []) {
    const bslug = m.brand && typeof m.brand === 'object' ? m.brand.slug : null
    if (bslug && m.slug) {
      paths.push(`/brand/${bslug}/${m.slug}`)
      brandOfModel.set(m.slug, bslug)
    }
  }
  for (const p of products.docs ?? []) if (p.sku) paths.push(`/product/${p.slug ?? p.id}-${p.sku}`)
  for (const pg of pages.docs ?? [])
    if (pg.slug && !RESERVED.has(pg.slug)) paths.push(`/${pg.slug}`)

  // «тип + модель» landing pages that reach the index threshold (Stage 8c).
  // Mirrors getSitemapPartTypeModels: in-stock products aggregated over
  // (partType) × (primary model + alsoFits), kept at >= COMBO_INDEX_MIN (3).
  const COMBO_INDEX_MIN = 3
  const inStock = await api(
    '/api/products?where[status][equals]=in_stock&where[quantity][greater_than]=0&limit=100000&depth=1',
  )
  const comboCount = new Map()
  for (const p of inStock.docs ?? []) {
    const pt = p.partType && typeof p.partType === 'object' ? p.partType.slug : null
    if (!pt) continue
    const ms = new Set()
    if (p.model && typeof p.model === 'object' && p.model.slug) ms.add(p.model.slug)
    for (const a of p.alsoFits ?? []) if (a && typeof a === 'object' && a.slug) ms.add(a.slug)
    for (const slug of ms) {
      const bslug = brandOfModel.get(slug)
      if (!bslug) continue
      const key = `/brand/${bslug}/${slug}/${pt}`
      comboCount.set(key, (comboCount.get(key) ?? 0) + 1)
    }
  }
  let combos = 0
  for (const [key, n] of comboCount)
    if (n >= COMBO_INDEX_MIN) {
      paths.push(key)
      combos++
    }
  console.log(`indexable «type + model» pages (≥${COMBO_INDEX_MIN}): ${combos}`)
  return { paths: [...new Set(paths)], cats, products }
}

const CONCURRENCY = Number(process.env.SEO_CONCURRENCY) || 12

async function mapPool(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

/** Non-existent addresses must 404 (both locales), Stage 8a §5. */
async function check404(fails) {
  const probes = [
    '/catalog/___no-such-category',
    '/brand/___no-such-brand',
    '/product/___no-such-product-000000',
    '/___no-such-page',
    '/ru/catalog/___no-such-category',
    '/ru/product/___no-such-product-000000',
  ]
  for (const p of probes) {
    const res = await fetch(`${BASE}${p}`)
    if (res.status !== 404) fails.push(`404-check: ${p} returned ${res.status} (expected 404)`)
  }
}

/** A paginated listing must self-canonicalize to ?page=N (Stage 8a §4). */
async function checkPagination(cats, fails) {
  const big = (cats.docs ?? []).find((c) => c.slug) // any category; ?page=2 is valid even if sparse
  if (!big) return
  const path = `/catalog/${big.slug}?page=2`
  const res = await fetch(`${BASE}${path}`)
  if (res.status !== 200) {
    fails.push(`pagination: ${path} returned ${res.status}`)
    return
  }
  const { canonical } = extract(await res.text())
  if (normPath(canonical) !== normPath(`/catalog/${big.slug}?page=2`))
    fails.push(`pagination: ${path} canonical is "${canonical}" (expected self with ?page=2)`)
}

/** Sitemap shards: valid XML, hreflang present, URL set == indexable set. */
async function checkSitemap(expectedPaths, fails) {
  // Auto-discover shards: /sitemap/0.xml, 1.xml, … until a 404.
  const locs = []
  let hadHreflang = false
  for (let i = 0; i < 64; i++) {
    const res = await fetch(`${BASE}/sitemap/${i}.xml`)
    if (res.status === 404) break
    if (res.status !== 200) {
      fails.push(`sitemap: /sitemap/${i}.xml returned ${res.status}`)
      break
    }
    const xml = await res.text()
    if (!xml.includes('<urlset')) fails.push(`sitemap: /sitemap/${i}.xml is not a urlset`)
    if (/hreflang="ru"/.test(xml)) hadHreflang = true
    for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) locs.push(normPath(m[1]))
  }
  if (!locs.length) {
    fails.push('sitemap: no URLs found across shards')
    return
  }
  if (!hadHreflang) fails.push('sitemap: no ru hreflang alternates found')

  const sitemapSet = new Set(locs)
  const expectedSet = new Set(expectedPaths.map(normPath))
  const missing = [...expectedSet].filter((p) => !sitemapSet.has(p))
  const extra = [...sitemapSet].filter((p) => !expectedSet.has(p))
  if (locs.length !== sitemapSet.size)
    fails.push(`sitemap: ${locs.length - sitemapSet.size} duplicate URL(s)`)
  if (missing.length)
    fails.push(
      `sitemap: ${missing.length} indexable URL(s) missing, e.g. ${missing.slice(0, 3).join(', ')}`,
    )
  if (extra.length)
    fails.push(`sitemap: ${extra.length} unexpected URL(s), e.g. ${extra.slice(0, 3).join(', ')}`)
  console.log(
    `sitemap: ${sitemapSet.size} URLs across shards, ${expectedSet.size} indexable entities expected`,
  )
}

async function run() {
  const { paths, cats } = await indexableData()
  console.log(`Crawling ${paths.length} indexable uk pages on ${BASE} (pool ${CONCURRENCY})\n`)

  const fails = []
  let done = 0

  const results = await mapPool(paths, CONCURRENCY, async (path) => {
    let res
    try {
      res = await fetch(`${BASE}${path}`)
    } catch (e) {
      return { path, error: `fetch failed: ${e.message}` }
    }
    done++
    if (done % 200 === 0) console.log(`  …${done}/${paths.length}`)
    if (res.status !== 200) return { path, error: `HTTP ${res.status}` }
    return { path, ...extract(await res.text()) }
  })

  const byTitle = new Map()
  let checked = 0

  for (const r of results) {
    const { path } = r
    if (r.error) {
      fails.push(`${path} — ${r.error}`)
      continue
    }
    const { title, desc, canonical, hreflang, ld, h1 } = r
    checked++

    if (h1 !== 1) fails.push(`${path} — ${h1} <h1> (expected exactly 1)`)
    if (!title) fails.push(`${path} — no <title>`)
    else if (title.length > TITLE_MAX)
      fails.push(`${path} — title ${title.length} > ${TITLE_MAX}: ${title}`)
    if (!desc) fails.push(`${path} — no meta description`)
    else if (desc.length > DESC_MAX)
      fails.push(`${path} — description ${desc.length} > ${DESC_MAX}`)

    // Canonical present and self-referencing (clean path).
    if (!canonical) fails.push(`${path} — no <link rel=canonical>`)
    else if (normPath(canonical) !== normPath(path))
      fails.push(`${path} — canonical "${normPath(canonical)}" ≠ self`)

    // hreflang pair: uk + ru + x-default.
    for (const lang of ['uk', 'ru', 'x-default']) {
      if (!hreflang.includes(lang)) fails.push(`${path} — missing hreflang "${lang}"`)
    }

    if (title && !TITLE_EXCEPTIONS.has(title)) {
      const seen = byTitle.get(title)
      if (seen) fails.push(`duplicate title "${title}" on ${path} and ${seen}`)
      else byTitle.set(title, path)
    }

    for (const block of ld) {
      try {
        JSON.parse(block)
      } catch {
        fails.push(`${path} — invalid JSON-LD`)
      }
    }
  }

  console.log(`checked ${checked} pages, ${byTitle.size} unique titles`)

  await check404(fails)
  await checkPagination(cats, fails)
  await checkSitemap(paths, fails)

  if (fails.length) {
    console.log(`\n✗ ${fails.length} problem(s):`)
    for (const f of fails) console.log(`  - ${f}`)
    process.exit(1)
  }
  console.log(
    '\n✓ 200 + one H1 + canonical + uk/ru/x-default hreflang each; titles/descriptions within' +
      ' length, unique; JSON-LD valid; 404s correct; sitemap valid and reconciles',
  )
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})
