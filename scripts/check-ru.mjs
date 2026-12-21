/**
 * check:ru (STAGE_RU_5) — read-only walk of the ru version on a running site:
 * what on /ru is still Ukrainian before the language switcher is turned on.
 *
 *   pnpm check:ru --origin=https://dlsautorozborka.com [--out=check-ru.csv] [--products=40]
 *
 * Only GET requests, one at a time, 300 ms apart: robots.txt is not needed,
 * addresses come from the sitemap shards (/sitemap/<id>.xml, uk; /ru is
 * prepended) and the public REST API (product → category, for picking products
 * across categories). Nothing is written, no cart, no order.
 *
 * Pages (all under /ru): home, catalog, every category, every brand, one model
 * and one «тип + модель» per brand, N products across categories (in sitemap
 * order, round-robin by category), search with results and an empty one,
 * contacts, about, vacancies (+ each vacancy), the four legal pages.
 *
 * Per page:
 *   • words with і/ї/є/ґ (letters Russian does not have), plus a short list of
 *     Ukrainian words without them (UK_PLAIN: «Б/в», «Новий», «та»…; false hits —
 *     ALLOW with the reason), in the visible text
 *     (tags stripped; script/style/noscript/template/svg skipped), <title>,
 *     meta description, alt, placeholder, aria-label, title= — with ±40 chars
 *     of context and the nearest dls-* class (where on the page it sits);
 *   • HTTP status, <html lang>, canonical;
 *   • internal links (<a href>) without the /ru prefix.
 *
 * Output: CSV (one row per finding) + a short summary on stdout. Exit 0 — it is
 * a report, not a gate. Not in CI (needs a live site).
 */
import { writeFileSync } from 'node:fs'

const arg = (name) =>
  process.argv.find((a) => a.startsWith('--' + name + '='))?.slice(name.length + 3)
const ORIGIN = (arg('origin') || '').replace(/\/$/, '')
if (!ORIGIN) {
  console.error('usage: pnpm check:ru --origin=https://<host> [--out=file.csv] [--products=40]')
  process.exit(2)
}
const OUT =
  arg('out') || 'check-ru-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '') + '.csv'
const N_PRODUCTS = Number(arg('products') || 40)
const PAUSE = 300
const SEARCH_HIT = arg('q') || 'фара'
const SEARCH_EMPTY = 'zzqxzzqx'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function get(path) {
  await sleep(PAUSE)
  const res = await fetch(ORIGIN + path, {
    redirect: 'manual',
    headers: { 'user-agent': 'dls-check-ru' },
  })
  const body = res.status === 200 ? await res.text() : (await res.arrayBuffer(), '')
  return { status: res.status, body, location: res.headers.get('location') || '' }
}

function decode(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
}

// ── addresses ─────────────────────────────────────────────────────────────
async function sitemapPaths() {
  const out = []
  for (let id = 0; id < 16; id++) {
    const r = await get('/sitemap/' + id + '.xml')
    if (r.status !== 200) break
    for (const m of r.body.matchAll(/<loc>([^<]+)<\/loc>/g)) out.push(new URL(m[1]).pathname)
  }
  return out
}

async function productCategories() {
  const map = new Map() // sku → category id
  for (let page = 1; page < 50; page++) {
    const r = await get(
      '/api/products?depth=0&limit=500&page=' +
        page +
        '&select%5Bsku%5D=true&select%5Bcategory%5D=true',
    )
    if (r.status !== 200) break
    const j = JSON.parse(r.body)
    for (const d of j.docs) if (d.sku) map.set(d.sku, d.category ?? null)
    if (!j.hasNextPage) break
  }
  return map
}

/** Round-robin across categories, evenly spaced inside each. */
function pickProducts(paths, cats, n) {
  const byCat = new Map()
  for (const p of paths) {
    const sku = [...cats.keys()].length ? skuOf(p, cats) : null
    const c = sku ? cats.get(sku) : 'unknown'
    if (!byCat.has(c)) byCat.set(c, [])
    byCat.get(c).push(p)
  }
  const lists = [...byCat.values()]
  const picked = []
  for (let round = 0; picked.length < n && round < 1000; round++) {
    let any = false
    for (const list of lists) {
      if (picked.length >= n) break
      const per = Math.ceil(n / lists.length)
      if (round >= list.length) continue
      // spread: take index round * step inside the list
      const step = Math.max(1, Math.floor(list.length / per))
      const i = round * step
      if (i < list.length) {
        picked.push(list[i])
        any = true
      }
    }
    if (!any) break
  }
  return picked
}
const skuCache = new Map()
function skuOf(path, cats) {
  if (skuCache.has(path)) return skuCache.get(path)
  const tail = path.replace(/^\/product\//, '')
  let found = null
  for (const sku of cats.keys())
    if (tail.endsWith('-' + sku) && (!found || sku.length > found.length)) found = sku
  skuCache.set(path, found)
  return found
}

// ── page scan ─────────────────────────────────────────────────────────────
const UK_WORD = /[A-Za-zА-ЯҐЄІЇа-яґєії'’ʼ-]*[ҐЄІЇґєії][A-Za-zА-ЯҐЄІЇа-яґєії'’ʼ-]*/g
const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg'])
const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
])

/**
 * Ukrainian words WITHOUT і/ї/є/ґ (STAGE_RU_5B) — the letter rule above misses
 * them. Whole words, case-insensitive (a letter/digit on either side → no match).
 */
const UK_PLAIN = ['Б/в', 'Новий', 'днів', 'та', 'або', 'Стан:', 'роки']
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
const UK_PLAIN_RE = new RegExp(
  '(?<![\\p{L}\\d/])(?:' + UK_PLAIN.map(esc).join('|') + ')(?![\\p{L}\\d])',
  'giu',
)

/**
 * False hits of UK_PLAIN: the word is also Russian (or Latin-script code) in
 * that context. Each entry — the word, a context test, and why it is fine.
 */
const ALLOW = [
  {
    word: 'та',
    test: /(?<![\p{L}])та\s+(же|самая|сторона|часть|деталь|модель)(?![\p{L}])/iu,
    why: 'Russian demonstrative «та» («та же», «та сторона»…), not the Ukrainian «та» = «и»',
  },
]
const allowedBy = (word, ctx) =>
  ALLOW.find((a) => a.word === word.toLowerCase() && a.test.test(ctx))
let allowedHits = 0

const context = (text, index, len) =>
  text
    .slice(Math.max(0, index - 40), index + len + 40)
    .replace(/\s+/g, ' ')
    .trim()

function words(text, where, field, push) {
  for (const m of text.matchAll(UK_WORD)) {
    const ctx = context(text, m.index, m[0].length)
    push({ field, where, word: m[0].replace(/^['’ʼ-]+|['’ʼ-]+$/g, ''), context: ctx })
  }
  for (const m of text.matchAll(UK_PLAIN_RE)) {
    const ctx = context(text, m.index, m[0].length)
    if (/[ҐЄІЇґєії]/.test(m[0])) continue // already caught by UK_WORD
    const allow = allowedBy(m[0], ctx)
    if (allow) {
      allowedHits++
      push({
        kind: 'allowed',
        field,
        where,
        word: m[0],
        context: ctx + ' [allow: ' + allow.why + ']',
      })
      continue
    }
    push({ field, where, word: m[0], context: ctx })
  }
}

function scan(html) {
  const found = []
  const push = (f) => found.push(f)
  const lang = html.match(/<html[^>]*\slang="([^"]*)"/i)?.[1] ?? ''
  const canonical = html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]*)"/i)?.[1] ?? ''
  const head = html.match(/<head[\s>][\s\S]*?<\/head>/i)?.[0] ?? ''
  const title = decode(head.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '')
  const desc = decode(head.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/)?.[1] ?? '')
  words(title, 'head', 'title', push)
  words(desc, 'head', 'description', push)

  const body = html.slice(html.search(/<body[\s>]/i))
  const stack = [] // {tag, cls}
  const links = []
  let skip = 0
  let text = ''
  let textWhere = ''
  const flush = () => {
    const t = decode(text).replace(/\s+/g, ' ').trim()
    if (t) words(t, textWhere, 'text', push)
    text = ''
  }
  const whereNow = () => {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i].cls) return stack[i].cls
    return ''
  }
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g
  for (const m of body.matchAll(re)) {
    if (m[4] !== undefined) {
      if (!skip) {
        const w = whereNow()
        if (w !== textWhere) flush()
        textWhere = w
        text += m[4]
      }
      continue
    }
    if (!m[2]) continue
    const tag = m[2].toLowerCase()
    const closing = m[1] === '/'
    const attrs = m[3] || ''
    if (closing) {
      if (SKIP.has(tag)) skip = Math.max(0, skip - 1)
      for (let i = stack.length - 1; i >= 0; i--)
        if (stack[i].tag === tag) {
          stack.length = i
          break
        }
      continue
    }
    flush()
    if (SKIP.has(tag)) {
      if (!/\/\s*$/.test(attrs)) skip++
      continue
    }
    if (skip) continue
    const cls =
      (attrs.match(/\sclass="([^"]*)"/)?.[1] ?? '')
        .split(/\s+/)
        .find((c) => c.startsWith('dls-')) || ''
    const where = cls || whereNow()
    for (const a of ['alt', 'placeholder', 'aria-label', 'title']) {
      const v = attrs.match(new RegExp('\\s' + a + '="([^"]*)"'))?.[1]
      if (v) words(decode(v), where, a, push)
    }
    if (tag === 'a') {
      const href = decode(attrs.match(/\shref="([^"]*)"/)?.[1] ?? '')
      let p = null
      if (href.startsWith('/') && !href.startsWith('//')) p = href
      else if (href.startsWith(ORIGIN + '/') || href === ORIGIN)
        p = href.slice(ORIGIN.length) || '/'
      if (
        p !== null &&
        !/^\/ru(\/|$|\?|#)/.test(p) &&
        !/^\/(api|_next|images|logos|icons|admin)\//.test(p)
      )
        links.push({ href, where })
    }
    if (!VOID.has(tag) && !/\/\s*$/.test(attrs)) stack.push({ tag, cls })
  }
  flush()
  return { lang, canonical, found, links }
}

// ── main ──────────────────────────────────────────────────────────────────
const csvCell = (v) => {
  const s = String(v ?? '')
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

async function main() {
  console.log('check:ru — ' + ORIGIN + ' (GET only, ' + PAUSE + ' ms apart)')
  const all = await sitemapPaths()
  const nonProduct = all.filter((p) => !p.startsWith('/product/'))
  const productPaths = all.filter((p) => p.startsWith('/product/'))
  const cats = await productCategories()

  const pages = [] // [type, ukPath]
  pages.push(['home', '/'], ['catalog', '/catalog'])
  for (const p of nonProduct) if (/^\/catalog\/[^/]+$/.test(p)) pages.push(['category', p])
  const brands = nonProduct.filter((p) => /^\/brand\/[^/]+$/.test(p))
  for (const b of brands) {
    pages.push(['brand', b])
    const model = nonProduct.find((p) => p.startsWith(b + '/') && p.split('/').length === 4)
    if (model) pages.push(['model', model])
    const combo = nonProduct.find((p) => p.startsWith(b + '/') && p.split('/').length === 5)
    if (combo) pages.push(['type-model', combo])
  }
  for (const p of pickProducts(productPaths, cats, N_PRODUCTS)) pages.push(['product', p])
  pages.push(['search-hit', '/search?q=' + encodeURIComponent(SEARCH_HIT)])
  pages.push(['search-empty', '/search?q=' + SEARCH_EMPTY])
  pages.push(['contacts', '/contacts'], ['about', '/about'])
  for (const p of nonProduct)
    if (p === '/vacancies' || p.startsWith('/vacancies/')) pages.push(['vacancies', p])
  for (const p of ['/oferta', '/policy', '/delivery', '/warranty']) pages.push(['legal', p])

  const rows = []
  const pageRows = []
  for (const [type, uk] of pages) {
    const path = '/ru' + (uk === '/' ? '' : uk)
    const r = await get(path)
    const s = r.status === 200 ? scan(r.body) : { lang: '', canonical: '', found: [], links: [] }
    const expectCanon = ORIGIN + path.replace(/\?.*$/, '')
    const canonOk = type.startsWith('search') || s.canonical === expectCanon
    const base = { type, url: path, status: r.status, lang: s.lang, canonical: s.canonical }
    pageRows.push({
      ...base,
      uk: s.found.filter((f) => f.kind !== 'allowed').length,
      links: s.links.length,
      canonOk,
    })
    if (r.status !== 200)
      rows.push({ ...base, kind: 'status', field: '', where: '', word: '', context: r.location })
    if (r.status === 200 && s.lang !== 'ru')
      rows.push({ ...base, kind: 'lang', field: '', where: '', word: s.lang, context: '' })
    if (r.status === 200 && !canonOk)
      rows.push({
        ...base,
        kind: 'canonical',
        field: '',
        where: '',
        word: '',
        context: 'expected ' + expectCanon,
      })
    for (const f of s.found) rows.push({ ...base, kind: 'uk-word', ...f })
    for (const l of s.links)
      rows.push({
        ...base,
        kind: 'link-no-ru',
        field: 'href',
        where: l.where,
        word: l.href,
        context: '',
      })
    process.stdout.write('.')
  }
  process.stdout.write('\n')

  const cols = [
    'type',
    'url',
    'status',
    'lang',
    'canonical',
    'kind',
    'field',
    'where',
    'word',
    'context',
  ]
  writeFileSync(
    OUT,
    [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') +
      '\n',
  )

  // summary
  const byType = new Map()
  for (const p of pageRows) {
    const t = byType.get(p.type) || { pages: 0, bad: 0, uk: 0, withUk: 0, links: 0 }
    t.pages++
    if (p.status !== 200 || p.lang !== 'ru' || !p.canonOk) t.bad++
    t.uk += p.uk
    if (p.uk) t.withUk++
    t.links += p.links
    byType.set(p.type, t)
  }
  console.log('pages: ' + pageRows.length + ' → ' + OUT)
  console.log(
    'type          pages  status/lang/canon≠ok  pages-with-uk  uk-words  links-without-/ru',
  )
  for (const [t, v] of byType)
    console.log(
      t.padEnd(14) +
        String(v.pages).padStart(5) +
        String(v.bad).padStart(22) +
        String(v.withUk).padStart(15) +
        String(v.uk).padStart(10) +
        String(v.links).padStart(19),
    )
  const words = new Map()
  for (const r of rows)
    if (r.kind === 'uk-word')
      words.set(r.word.toLowerCase(), (words.get(r.word.toLowerCase()) || 0) + 1)
  console.log(
    'distinct uk words: ' + words.size + '; allow-listed hits: ' + allowedHits + '; top 30:',
  )
  console.log(
    [...words]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 30)
      .map(([w, n]) => w + ' ' + n)
      .join(', '),
  )
  const lk = new Map()
  for (const r of rows) if (r.kind === 'link-no-ru') lk.set(r.word, (lk.get(r.word) || 0) + 1)
  if (lk.size)
    console.log(
      'links without /ru: ' +
        [...lk]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 15)
          .map(([w, n]) => w + ' ×' + n)
          .join(', '),
    )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
