/**
 * Stage 3c final pass — export/built screenshot pairs for the pages the 27.11
 * session left uncovered (quick-view, Обране, Порівняння, «Ви дивилися»,
 * Заброньовано, brand/model), the sticky buy bar (P3), and the 1536/1920 widths.
 *
 *   BASE_URL=http://localhost:3000 node scripts/design-compare-3c-final.mjs [filter]
 *
 * Requires the PROD app running at BASE_URL (standalone server, HOSTNAME=::) and
 * Playwright chromium. The export is served from docs/design-export by a tiny
 * static server so <dc-import> header/footer + support.js resolve over http.
 * Optional [filter] substring limits which jobs run.
 */
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { join, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EXPORT_DIR = join(ROOT, 'docs/design-export')
const OUT = join(ROOT, 'docs/stages/stage3c/compare/final')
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

// --- product URLs from the seed ---------------------------------------------
const DISKS = '/product/dysky-r16-6x139-7-toyota-hilux-dls-3c-125-DLS-3C-125' // model = null (no primary model)
const RESERVED =
  '/product/val-kardannyi-zadnii-v-zbori-ford-ranger-mazda-b2500-2-5-dti-1998-2006-5238525-dls-3c-118-DLS-3C-118' // long name + Заброньовано
const SOLD = '/product/kapot-ford-ranger-mazda-b2500-2-5-dti-98-06-dls-3c-117-DLS-3C-117'

const SKUS = ['DLS-3C-101', 'DLS-3C-125', 'DLS-3C-118', 'DLS-3C-117', 'DLS-3C-124']

const seedLS = (store) => (page) =>
  page.addInitScript((s) => {
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v))
  }, store)

// Reveal + settle the sticky bar: scroll past the buy actions; force data-in as a
// fallback so the shot is deterministic even if the IO hasn't fired yet.
const revealSticky = async (page) => {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.6))
  await page.waitForTimeout(500)
  const on = await page.evaluate(() => {
    const bar = document.querySelector('.dls-pd-bar')
    return bar?.getAttribute('data-in') === 'true'
  })
  if (!on) {
    await page.evaluate(() => {
      document.querySelector('.dls-pd-bar')?.setAttribute('data-in', 'true')
    })
  }
  await page.waitForTimeout(300)
  return on // true = genuinely triggered by scroll, false = forced
}

const openQuickView = async (page) => {
  await page.locator('button[aria-label="Швидкий перегляд"]').first().click()
  await page.waitForTimeout(900)
}

// --- jobs --------------------------------------------------------------------
/** @type {Array<{out:string,url:string,w:number,h?:number,full?:boolean,prep?:Function,act?:Function,note?:string}>} */
const JOBS = [
  // ---- export references (one width each; composition reference) ----
  { out: 'exp-product-1280', url: exp('DLSProduct.dc.html'), w: 1280, full: true },
  { out: 'exp-quickview-1280', url: exp('DLSQuickView.dc.html'), w: 1280, full: true },
  { out: 'exp-favorites-1280', url: exp('DLSFavorites.dc.html'), w: 1280, full: true },
  { out: 'exp-compare-1280', url: exp('DLSCompare.dc.html'), w: 1280, full: true },
  { out: 'exp-compare-states-1280', url: exp('DLSCompare-Стани.dc.html'), w: 1280, full: true },
  { out: 'exp-recent-1280', url: exp('DLSRecent.dc.html'), w: 1280, full: true },
  { out: 'exp-catalog-1280', url: exp('DLSCatalog.dc.html'), w: 1280, full: true },
  { out: 'exp-brandtabs-1280', url: exp('DLSBrandTabs.dc.html'), w: 1280, full: true },
  { out: 'exp-brandindex-1280', url: exp('DLSBrandIndex.dc.html'), w: 1280, full: true },

  // ---- P3 sticky buy bar (viewport shot, bar visible) ----
  { out: 'sticky-disks-390', url: DISKS, w: 390, h: 844, act: revealSticky },
  { out: 'sticky-disks-1280', url: DISKS, w: 1280, h: 860, act: revealSticky },
  { out: 'sticky-disks-1920', url: DISKS, w: 1920, h: 980, act: revealSticky },
  { out: 'sticky-longname-390', url: RESERVED, w: 390, h: 844, act: revealSticky },
  { out: 'sticky-longname-1280', url: RESERVED, w: 1280, h: 860, act: revealSticky },
  { out: 'sticky-longname-1920', url: RESERVED, w: 1920, h: 980, act: revealSticky },

  // ---- P5 product full pages (widths) ----
  { out: 'product-disks-1536', url: DISKS, w: 1536, full: true },
  { out: 'product-disks-1920', url: DISKS, w: 1920, full: true },
  { out: 'product-reserved-1280', url: RESERVED, w: 1280, full: true },
  { out: 'product-reserved-1536', url: RESERVED, w: 1536, full: true },
  { out: 'product-sold-1280', url: SOLD, w: 1280, full: true },

  // ---- P5 quick-view (built) ----
  { out: 'quickview-1280', url: '/catalog', w: 1280, h: 1000, act: openQuickView },
  { out: 'quickview-390', url: '/catalog', w: 390, h: 844, act: openQuickView },

  // ---- P5 Обране (localStorage) ----
  {
    out: 'favorites-1280',
    url: '/favorites',
    w: 1280,
    full: true,
    prep: seedLS({ dls_wishlist: SKUS }),
  },
  {
    out: 'favorites-1536',
    url: '/favorites',
    w: 1536,
    full: true,
    prep: seedLS({ dls_wishlist: SKUS }),
  },

  // ---- P5 Порівняння (localStorage) ----
  {
    out: 'compare-1280',
    url: '/compare',
    w: 1280,
    full: true,
    prep: seedLS({ dls_compare: ['DLS-3C-101', 'DLS-3C-124', 'DLS-3C-118'] }),
  },
  {
    out: 'compare-1536',
    url: '/compare',
    w: 1536,
    full: true,
    prep: seedLS({ dls_compare: ['DLS-3C-101', 'DLS-3C-124', 'DLS-3C-118'] }),
  },

  // ---- P5 «Ви дивилися» (localStorage) on a product page ----
  {
    out: 'recent-1280',
    url: DISKS,
    w: 1280,
    full: true,
    prep: seedLS({ dls_viewed: ['DLS-3C-101', 'DLS-3C-124', 'DLS-3C-117', 'DLS-3C-118'] }),
  },

  // ---- P5 Заброньовано card in catalog is filtered out (Р39); state lives on
  //      the product page + Обране. Product page reserved captured above; here the
  //      Обране list carries the reserved SKU so the «Заброньовано» badge shows.

  // ---- P5 brand / model pages (widths) ----
  { out: 'brand-ford-1280', url: '/brand/ford', w: 1280, full: true },
  { out: 'brand-ford-1536', url: '/brand/ford', w: 1536, full: true },
  { out: 'brand-ford-1920', url: '/brand/ford', w: 1920, full: true },
  { out: 'model-l200-1280', url: '/brand/mitsubishi/l200-iv-2005', w: 1280, full: true },
  { out: 'model-l200-1536', url: '/brand/mitsubishi/l200-iv-2005', w: 1536, full: true },
  { out: 'model-l200-1920', url: '/brand/mitsubishi/l200-iv-2005', w: 1920, full: true },

  // ---- P5 catalog / category widths ----
  { out: 'catalog-1536', url: '/catalog', w: 1536, full: true },
  { out: 'catalog-1920', url: '/catalog', w: 1920, full: true },
  { out: 'category-disks-1536', url: '/catalog/shyny-ta-dysky', w: 1536, full: true },
  { out: 'category-disks-1920', url: '/catalog/shyny-ta-dysky', w: 1920, full: true },

  // ---- P1 /ru header USP + «Приймаємо» pills from settings (uk fallback) ----
  { out: 'ru-product-1280', url: '/ru' + DISKS, w: 1280, full: true },
]

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch()
const done = []
const triggered = []
for (const job of JOBS) {
  if (FILTER && !job.out.includes(FILTER)) continue
  const url = job.url.startsWith('http') ? job.url : `${BASE_URL}${job.url}`
  const ctx = await browser.newContext({
    viewport: { width: job.w, height: job.h || 900 },
    deviceScaleFactor: 1,
  })
  const page = await ctx.newPage()
  if (job.prep) await job.prep(page)
  try {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 25000 })
  } catch {
    await page.waitForTimeout(1500)
  }
  await page.waitForTimeout(700)
  let flag
  if (job.act) flag = await job.act(page)
  await page.screenshot({ path: join(OUT, `${job.out}.png`), fullPage: Boolean(job.full) })
  done.push(job.out)
  if (job.act === revealSticky) triggered.push(`${job.out}: ${flag ? 'scroll' : 'forced'}`)
  console.log('shot', job.out)
  await ctx.close()
}
await browser.close()
server.close()
console.log(`\nwrote ${done.length} shots to docs/stages/stage3c/compare/final/`)
if (triggered.length) console.log('sticky reveal:', triggered.join(', '))
