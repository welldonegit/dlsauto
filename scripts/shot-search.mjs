/**
 * Stage 4 — export/built screenshot pairs for the search results page (DLSSearch)
 * and the header autocomplete (no export → built only).
 *
 *   BASE_URL=http://localhost:3000 node scripts/shot-search.mjs [filter]
 *
 * Needs the PROD app at BASE_URL and Playwright chromium. The export renders from
 * docs/design-export via a tiny static server (support.js resolves header/footer).
 */
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { join, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(join('/workspaces/dlsauto', 'noop.js'))
const { chromium } = require('@playwright/test')

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EXPORT_DIR = join(ROOT, 'docs/design-export')
const OUT = join(ROOT, 'docs/stages/stage4/compare')
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000'
const FILTER = process.argv[2] || ''

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
}

const server = createServer(async (req, res) => {
  try {
    const url = decodeURIComponent((req.url || '/').split('?')[0])
    const file = join(EXPORT_DIR, url === '/' ? 'index.html' : url)
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
})
await new Promise((r) => server.listen(0, r))
const PORT = server.address().port
const exp = (name) => `http://127.0.0.1:${PORT}/${encodeURIComponent(name)}`
const q = (s) => `${BASE_URL}/search?q=${encodeURIComponent(s)}`
const qru = (s) => `${BASE_URL}/ru/search?q=${encodeURIComponent(s)}`
const WIDTHS = [390, 1280, 1536, 1920]

// Type into the header search and wait for the suggestions dropdown.
const openSuggest = async (page) => {
  const input = page.locator('.dls-hsearch__input:visible').first()
  await input.click()
  await input.type('фар', { delay: 40 })
  await page.waitForTimeout(600)
  await page.waitForSelector('.dls-hsearch__list', { timeout: 4000 }).catch(() => {})
  await page.waitForTimeout(300)
}

const JOBS = [
  // export reference (DLSSearch default scenario = «results», q=«фара L200»)
  ...WIDTHS.map((w) => ({ out: `exp-search-${w}`, url: exp('DLSSearch.dc.html'), w, full: true })),

  // built results (uk) — q=фара returns a populated grid in the seed
  ...WIDTHS.map((w) => ({ out: `search-results-${w}`, url: q('фара'), w, full: true })),
  // built results (ru)
  { out: 'search-results-ru-1280', url: qru('фара'), w: 1280, full: true },
  { out: 'search-results-ru-390', url: qru('фара'), w: 390, full: true },

  // parse chips with a car + word (фара Ranger)
  { out: 'search-chips-1280', url: q('фара Ranger'), w: 1280, full: true },

  // empty state (uk + ru) + «Нові надходження»
  ...WIDTHS.map((w) => ({ out: `search-empty-${w}`, url: q('капот Tesla'), w, full: true })),
  { out: 'search-empty-ru-1280', url: qru('капот Tesla'), w: 1280, full: true },

  // exact sold/reserved match shown first with status
  { out: 'search-sold-1280', url: q('4505827'), w: 1280, full: true },
  { out: 'search-sold-390', url: q('4505827'), w: 390, full: true },

  // autocomplete dropdown (no export) — typed on a non-home page (/catalog)
  { out: 'suggest-1280', url: `${BASE_URL}/catalog`, w: 1280, h: 900, act: openSuggest },
  { out: 'suggest-390', url: `${BASE_URL}/catalog`, w: 390, h: 844, act: openSuggest },
  { out: 'suggest-ru-1280', url: `${BASE_URL}/ru/catalog`, w: 1280, h: 900, act: openSuggest },
]

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch()
const done = []
for (const job of JOBS) {
  if (FILTER && !job.out.includes(FILTER)) continue
  const ctx = await browser.newContext({
    viewport: { width: job.w, height: job.h || 900 },
    deviceScaleFactor: 1,
  })
  const page = await ctx.newPage()
  try {
    await page.goto(job.url, { waitUntil: 'networkidle', timeout: 30000 })
  } catch {
    await page.waitForTimeout(1500)
  }
  await page.waitForTimeout(700)
  if (job.act) await job.act(page)
  await page.screenshot({ path: join(OUT, `${job.out}.png`), fullPage: Boolean(job.full) })
  done.push(job.out)
  console.log('shot', job.out)
  await ctx.close()
}
await browser.close()
server.close()
console.log(`\nwrote ${done.length} shots to docs/stages/stage4/compare/`)
