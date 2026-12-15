/**
 * SEO audit (Stage 8b §5 + Stage 8a §7). Enumerates every indexable page type
 * across the FULL catalog from the public REST API, fetches each uk page off the
 * RUNNING prod server, and asserts:
 *   • HTTP 200 + <title> present and ≤ 60 chars;
 *   • <meta name="description"> present and ≤ 160 chars;
 *   • a <link rel="canonical"> pointing at the page's own clean URL;
 *   • hreflang by the ru-indexing switch (SEO C1, `settings.showLanguageSwitcher`):
 *     on → uk + ru + x-default (Stage 8a §7); off → no hreflang at all;
 *   • no robots noindex on an indexable uk page;
 *   • no two indexable pages share the same title (exceptions listed below);
 *   • no two indexable pages share the same description — listed in groups
 *     (SEO C1); a product's description carries its sku;
 *   • exactly one <h1> per page (Stage 8b §2);
 *   • every <script type="application/ld+json"> block parses as JSON, and the
 *     fields Google requires are there (SEO C1): BreadcrumbList ≥ 2 items with
 *     position + name (+ item except the last); Product — name, image, offers
 *     with price + priceCurrency, and the seller.
 * Plus, once over the whole run (Stage 8a §7):
 *   • a sample of non-existent URLs (uk + ru) return 404;
 *   • a paginated listing's ?page=2 is 200 with its own ?page=2 canonical;
 *   • the sitemap shards are valid XML and their URL set matches the set of
 *     published/indexable entities exactly; ru on → every entry has uk/ru/
 *     x-default, ru off → no /ru address and no hreflang anywhere;
 *   • ru sample (home, catalog, category, brand, model, «тип + модель», product
 *     in stock and sold, CMS page, vacancies): 200, self canonical under /ru;
 *     ru on → indexable + hreflang; ru off → noindex, no hreflang;
 *   • robots.txt (prod) does not close /ru (else the noindex is never read);
 *   • redirects: 308 on a stale product slug, an old sku (previousSkus) and a
 *     trailing «/»; 307 on a «тип + модель» with no products in stock.
 *
 * `--ru=on|off` additionally asserts the switch is in that state, so a run
 * cannot silently check the wrong one.
 *
 *   BASE_URL=http://localhost:3000 node scripts/check-seo.mjs
 *
 * Needs the prod standalone server (HOSTNAME=::) and a seeded/imported DB — like
 * check-revalidation.mjs it is NOT in `pnpm test` (CI has no DB/server). All uk
 * URLs are crawled; ru — the sample above (ru lives at /ru as an alternate).
 */
const BASE = process.env.BASE_URL || 'http://localhost:3000'
const TITLE_MAX = 60
const DESC_MAX = 160

// Titles that may legitimately repeat (none expected today; keep the list explicit).
const TITLE_EXCEPTIONS = new Set([])

const api = async (path) => (await fetch(`${BASE}${path}`)).json()

/** Is the ru version open to indexing? Mirrors `ruIndexed` in src/lib/meta.ts. */
async function ruOpenState() {
  const settings = await api('/api/globals/settings?depth=0')
  return !!settings?.showLanguageSwitcher
}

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
  const robots = (html.match(/<meta[^>]+name="robots"[^>]+content="([^"]*)"/i)?.[1] ?? '').trim()
  return { title, desc, canonical, hreflang, ld, h1, robots }
}

/** The set of indexable entities — the single source for both the crawl and the
 *  sitemap reconciliation. Mirrors src/app/sitemap.ts exactly. */
async function indexableData() {
  const [cats, brands, models, products, pages, vacancies] = await Promise.all([
    api('/api/categories?where[published][equals]=true&limit=500&depth=0'),
    api('/api/brands?where[published][equals]=true&limit=500&depth=0'),
    api('/api/models?where[published][equals]=true&limit=5000&depth=1'),
    api(
      '/api/products?where[status][not_equals]=hidden&where[needsReview][not_equals]=true&limit=100000&depth=0',
    ),
    api('/api/pages?where[published][equals]=true&limit=500&depth=0'),
    api('/api/vacancies?where[published][equals]=true&limit=1000&depth=0'),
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
  // «Вакансії» and each published vacancy (STAGE_VACANCIES, in the sitemap since 08.12).
  paths.push('/vacancies')
  for (const v of vacancies.docs ?? []) if (v.slug) paths.push(`/vacancies/${v.slug}`)
  // product path → sku, for the «description carries the sku» rule.
  const skuOfPath = new Map()
  for (const p of products.docs ?? [])
    if (p.sku) skuOfPath.set(`/product/${p.slug ?? p.id}-${p.sku}`, p.sku)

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
  const comboPaths = [...comboCount].filter(([, n]) => n >= COMBO_INDEX_MIN).map(([k]) => k)
  return {
    paths: [...new Set(paths)],
    cats,
    products,
    skuOfPath,
    comboCount,
    comboPaths,
    brandOfModel,
    inStock,
  }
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
async function checkSitemap(expectedPaths, ruOpen, fails) {
  // Auto-discover shards: /sitemap/0.xml, 1.xml, … until a 404.
  const locs = []
  let entries = 0
  let withRu = 0
  let anyRu = false
  let anyHreflang = false
  for (let i = 0; i < 64; i++) {
    const res = await fetch(`${BASE}/sitemap/${i}.xml`)
    if (res.status === 404) break
    if (res.status !== 200) {
      fails.push(`sitemap: /sitemap/${i}.xml returned ${res.status}`)
      break
    }
    const xml = await res.text()
    if (!xml.includes('<urlset')) fails.push(`sitemap: /sitemap/${i}.xml is not a urlset`)
    for (const u of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      entries++
      const langs = new Set([...u[1].matchAll(/hreflang="([^"]+)"/gi)].map((m) => m[1]))
      if (langs.size) anyHreflang = true
      if (['uk', 'ru', 'x-default'].every((l) => langs.has(l))) withRu++
      if (/https?:\/\/[^"<]+\/ru(?:[/"<]|$)/.test(u[1])) anyRu = true
    }
    for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) locs.push(normPath(m[1]))
  }
  if (!locs.length) {
    fails.push('sitemap: no URLs found across shards')
    return
  }
  if (ruOpen && withRu !== entries)
    fails.push(`sitemap: ru on, but ${entries - withRu} of ${entries} entries lack uk/ru/x-default`)
  if (!ruOpen && anyRu) fails.push('sitemap: ru off, but a /ru address is listed')
  if (!ruOpen && anyHreflang) fails.push('sitemap: ru off, but hreflang alternates are listed')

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

/** Structured-data fields Google requires (SEO C1, Search Central docs read 15.12). */
function checkLd(path, blocks, fails) {
  const nodes = []
  for (const block of blocks) {
    let data
    try {
      data = JSON.parse(block)
    } catch {
      fails.push(`${path} — invalid JSON-LD`)
      continue
    }
    for (const n of [data, ...(Array.isArray(data['@graph']) ? data['@graph'] : [])]) nodes.push(n)
  }
  for (const n of nodes) {
    if (n['@type'] === 'BreadcrumbList') {
      const items = n.itemListElement ?? []
      if (items.length < 2) fails.push(`${path} — BreadcrumbList with ${items.length} item(s) (≥2)`)
      items.forEach((it, i) => {
        if (it.position !== i + 1 || !it.name || (i < items.length - 1 && !it.item))
          fails.push(`${path} — BreadcrumbList item ${i + 1} lacks position/name/item`)
      })
    }
    if (n['@type'] === 'Product') {
      const o = n.offers ?? {}
      const missing = [
        !n.name && 'name',
        !(Array.isArray(n.image) ? n.image.length : n.image) && 'image',
        (o.price == null || o.price === '') && 'offers.price',
        !o.priceCurrency && 'offers.priceCurrency',
        !o.availability && 'offers.availability',
        !o.seller?.name && 'offers.seller',
      ].filter(Boolean)
      if (missing.length) fails.push(`${path} — Product lacks ${missing.join(', ')}`)
    }
  }
  return nodes
}

/** robots.txt must not close /ru: a blocked page's noindex is never read. */
async function checkRobots(fails) {
  const txt = await (await fetch(`${BASE}/robots.txt`)).text()
  for (const m of txt.matchAll(/^Disallow:\s*(\S+)/gim)) {
    const v = m[1]
    if (v === '/' || v === '/ru' || v === '/ru/' || v === '/ru*')
      fails.push(`robots.txt: «Disallow: ${v}» closes /ru (or the whole site)`)
  }
}

/** The ru sample: 200, self canonical under /ru, indexing by the switch. */
async function checkRuSample(sample, ruOpen, fails) {
  for (const path of sample) {
    const ru = path === '/' ? '/ru' : `/ru${path}`
    const res = await fetch(`${BASE}${ru}`)
    if (res.status !== 200) {
      fails.push(`ru: ${ru} returned ${res.status}`)
      continue
    }
    const { canonical, hreflang, robots } = extract(await res.text())
    if (normPath(canonical) !== normPath(ru))
      fails.push(`ru: ${ru} canonical "${canonical}" ≠ self`)
    const noindex = /noindex/i.test(robots)
    if (ruOpen) {
      if (noindex) fails.push(`ru: ${ru} — noindex while ru is on`)
      for (const l of ['uk', 'ru', 'x-default'])
        if (!hreflang.includes(l)) fails.push(`ru: ${ru} — missing hreflang "${l}"`)
    } else {
      if (!noindex) fails.push(`ru: ${ru} — no noindex while ru is off`)
      if (hreflang.length) fails.push(`ru: ${ru} — hreflang present while ru is off`)
    }
  }
  console.log(`ru sample: ${sample.length} pages (ru ${ruOpen ? 'on' : 'off'})`)
}

/** One redirect probe: status and target path. */
async function expectRedirect(from, status, to, fails) {
  const res = await fetch(`${BASE}${from}`, { redirect: 'manual' })
  const loc = res.headers.get('location') ?? ''
  if (res.status !== status || normPath(loc) !== normPath(to))
    fails.push(`redirect: ${from} → ${res.status} ${loc || '(none)'} (expected ${status} ${to})`)
}

/** 308 on stale slug / old sku / trailing slash, 307 on an empty «тип + модель». */
async function checkRedirects(data, fails) {
  const prods = (data.products.docs ?? []).filter((p) => p.sku && p.slug)
  const p = prods[0]
  let probes = 0
  if (p) {
    const canon = `/product/${p.slug}-${p.sku}`
    await expectRedirect(`/product/no-such-slug-${p.sku}`, 308, canon, fails)
    await expectRedirect(`/ru/product/no-such-slug-${p.sku}`, 308, `/ru${canon}`, fails)
    probes += 2
  }
  const skus = new Set(prods.map((x) => x.sku))
  const withPrev = prods.find((x) =>
    (x.previousSkus ?? []).some((s) => s && !skus.has(s) && s !== x.sku),
  )
  if (withPrev) {
    const old = withPrev.previousSkus.find((s) => s && !skus.has(s))
    await expectRedirect(
      `/product/${withPrev.slug}-${old}`,
      308,
      `/product/${withPrev.slug}-${withPrev.sku}`,
      fails,
    )
    probes++
  } else fails.push('redirect: no product with a previous sku to probe')
  await expectRedirect('/catalog/', 308, '/catalog', fails)
  await expectRedirect('/ru/catalog/', 308, '/ru/catalog', fails)
  probes += 2

  // «тип + модель» with 0 in stock: a real part type × a real model, no stock.
  const types = await api('/api/part-types?limit=1000&depth=0')
  const typeSlugs = (types.docs ?? []).map((t) => t.slug).filter(Boolean)
  let found = null
  outer: for (const [mslug, bslug] of data.brandOfModel)
    for (const t of typeSlugs)
      if (!data.comboCount.has(`/brand/${bslug}/${mslug}/${t}`)) {
        found = { bslug, mslug, t }
        break outer
      }
  if (found) {
    const { bslug, mslug, t } = found
    await expectRedirect(`/brand/${bslug}/${mslug}/${t}`, 307, `/brand/${bslug}/${mslug}`, fails)
    probes++
  } else fails.push('redirect: no empty «тип + модель» to probe')
  console.log(`redirects: ${probes} probes`)
}

async function run() {
  const data = await indexableData()
  const { paths, cats, skuOfPath } = data
  const ruOpen = await ruOpenState()
  console.log(`ru version: ${ruOpen ? 'ON (indexed)' : 'OFF (noindex, no hreflang)'}`)
  const expectRu = process.argv.find((a) => a.startsWith('--ru='))?.slice(5)
  if (expectRu && expectRu !== (ruOpen ? 'on' : 'off')) {
    console.log(`✗ --ru=${expectRu}, but the switch is ${ruOpen ? 'on' : 'off'}`)
    process.exit(1)
  }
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
  const byDesc = new Map()
  let checked = 0

  for (const r of results) {
    const { path } = r
    if (r.error) {
      fails.push(`${path} — ${r.error}`)
      continue
    }
    const { title, desc, canonical, hreflang, ld, h1, robots } = r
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

    // hreflang by the ru switch: on → uk + ru + x-default; off → none.
    if (ruOpen) {
      for (const lang of ['uk', 'ru', 'x-default']) {
        if (!hreflang.includes(lang)) fails.push(`${path} — missing hreflang "${lang}"`)
      }
    } else if (hreflang.length) fails.push(`${path} — hreflang present while ru is off`)
    if (/noindex/i.test(robots)) fails.push(`${path} — robots "${robots}" on an indexable page`)

    if (desc) byDesc.set(desc, [...(byDesc.get(desc) ?? []), path])
    const sku = skuOfPath.get(path)
    if (sku && desc && !desc.includes(sku)) fails.push(`${path} — description lacks the sku`)

    if (title && !TITLE_EXCEPTIONS.has(title)) {
      const seen = byTitle.get(title)
      if (seen) fails.push(`duplicate title "${title}" on ${path} and ${seen}`)
      else byTitle.set(title, path)
    }

    checkLd(path, ld, fails)
  }

  console.log(
    `checked ${checked} pages, ${byTitle.size} unique titles, ${byDesc.size} unique descriptions`,
  )
  const descGroups = [...byDesc].filter(([, ps]) => ps.length > 1)
  if (descGroups.length) {
    const pages = descGroups.reduce((n, [, ps]) => n + ps.length, 0)
    console.log(`\nduplicate descriptions: ${descGroups.length} group(s) on ${pages} page(s)`)
    for (const [d, ps] of descGroups) {
      console.log(`  «${d}»`)
      for (const p of ps) console.log(`      ${p}`)
    }
    fails.push(
      `duplicate descriptions: ${descGroups.length} group(s) on ${pages} page(s) (listed above)`,
    )
  }

  await check404(fails)
  await checkPagination(cats, fails)
  await checkSitemap(paths, ruOpen, fails)
  await checkRobots(fails)
  await checkRedirects(data, fails)

  // ru sample: one of each page type, the in-stock and a sold product.
  const pick = (re) => paths.find((p) => re.test(p))
  const soldDoc = (data.products.docs ?? []).find(
    (p) => p.sku && (p.status === 'sold' || p.quantity === 0),
  )
  const stockDoc = (data.inStock.docs ?? []).find((p) => p.sku)
  const sample = [
    '/',
    '/catalog',
    pick(/^\/catalog\/[^/]+$/),
    pick(/^\/brand\/[^/]+$/),
    pick(/^\/brand\/[^/]+\/[^/]+$/),
    data.comboPaths[0],
    stockDoc && `/product/${stockDoc.slug ?? stockDoc.id}-${stockDoc.sku}`,
    soldDoc && `/product/${soldDoc.slug ?? soldDoc.id}-${soldDoc.sku}`,
    '/contacts',
    pick(/^\/(?!catalog|brand|product|vacancies|contacts)[^/]+$/),
    '/vacancies',
  ].filter(Boolean)
  await checkRuSample([...new Set(sample)], ruOpen, fails)

  if (fails.length) {
    console.log(`\n✗ ${fails.length} problem(s):`)
    for (const f of fails) console.log(`  - ${f}`)
    process.exit(1)
  }
  console.log(
    `\n✓ ru ${ruOpen ? 'on' : 'off'}: 200 + one H1 + canonical + hreflang by the switch each;` +
      ' titles/descriptions within length, unique, sku in product descriptions; JSON-LD valid' +
      ' with required fields; 404s, redirects, robots, ru sample correct; sitemap reconciles',
  )
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})
