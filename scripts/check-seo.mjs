/**
 * SEO audit (Stage 8b §5). Enumerates every indexable page type across the FULL
 * catalog from the public REST API, fetches each uk page off the RUNNING prod
 * server, and asserts:
 *   • <title> present and ≤ 60 chars;
 *   • <meta name="description"> present and ≤ 160 chars;
 *   • no two indexable pages share the same title (exceptions listed below);
 *   • exactly one <h1> per page (Stage 8b §2);
 *   • every <script type="application/ld+json"> block parses as JSON.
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

function extract(html) {
  const title = decode((html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').trim())
  const desc = decode(
    (html.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/)?.[1] ?? '').trim(),
  )
  const ld = [
    ...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g),
  ].map((m) => m[1])
  const h1 = (html.match(/<h1[\s>]/g) ?? []).length
  return { title, desc, ld, h1 }
}

async function urls() {
  const list = ['/', '/catalog', '/contacts']
  const [cats, brands, models, products, pages] = await Promise.all([
    api('/api/categories?where[published][equals]=true&limit=200&depth=0'),
    api('/api/brands?where[published][equals]=true&limit=200&depth=0'),
    api('/api/models?where[published][equals]=true&limit=1000&depth=1'),
    api('/api/products?where[status][not_equals]=hidden&limit=5000&depth=0'),
    api('/api/pages?where[published][equals]=true&limit=200&depth=0'),
  ])
  for (const c of cats.docs ?? []) if (c.slug) list.push(`/catalog/${c.slug}`)
  for (const b of brands.docs ?? []) if (b.slug) list.push(`/brand/${b.slug}`)
  for (const m of models.docs ?? []) {
    const bslug = m.brand && typeof m.brand === 'object' ? m.brand.slug : null
    if (bslug && m.slug) list.push(`/brand/${bslug}/${m.slug}`)
  }
  for (const p of products.docs ?? []) list.push(`/product/${p.slug ?? p.id}-${p.sku}`)
  // 'home' is the explicit `/` route; '404' is the not-found content holder
  // (rendered by the error handler, noindex — not a standalone indexable page).
  const NON_INDEXABLE_SLUGS = new Set(['home', '404'])
  for (const pg of pages.docs ?? [])
    if (pg.slug && !NON_INDEXABLE_SLUGS.has(pg.slug)) list.push(`/${pg.slug}`)
  // A CMS page may share a slug with an explicit route (e.g. contacts) — dedupe.
  return [...new Set(list)]
}

// The full catalog is ~1.2k pages; fetch with a bounded pool so a full run
// finishes in a minute or two. Per-page checks run as each response lands;
// title dedup is a second pass over the original order so "first seen" stays
// deterministic regardless of which fetch resolves first.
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

async function run() {
  const list = await urls()
  console.log(`Crawling ${list.length} indexable uk pages on ${BASE} (pool ${CONCURRENCY})\n`)

  const fails = []
  let done = 0

  const results = await mapPool(list, CONCURRENCY, async (path) => {
    let res
    try {
      res = await fetch(`${BASE}${path}`)
    } catch (e) {
      return { path, error: `fetch failed: ${e.message}` }
    }
    done++
    if (done % 200 === 0) console.log(`  …${done}/${list.length}`)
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
    const { title, desc, ld, h1 } = r
    checked++

    if (h1 !== 1) fails.push(`${path} — ${h1} <h1> (expected exactly 1)`)
    if (!title) fails.push(`${path} — no <title>`)
    else if (title.length > TITLE_MAX)
      fails.push(`${path} — title ${title.length} > ${TITLE_MAX}: ${title}`)
    if (!desc) fails.push(`${path} — no meta description`)
    else if (desc.length > DESC_MAX)
      fails.push(`${path} — description ${desc.length} > ${DESC_MAX}`)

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
  if (fails.length) {
    console.log(`\n✗ ${fails.length} problem(s):`)
    for (const f of fails) console.log(`  - ${f}`)
    process.exit(1)
  }
  console.log('\n✓ one H1 each, titles/descriptions within length, unique, JSON-LD valid')
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})
