/**
 * Halloween bats — export / built frame pairs (STAGE_HALLOWEEN_BATS).
 *
 *   BASE_URL=http://localhost:3000 node scripts/halloween-bats-compare.mjs
 *
 * Needs the app at BASE_URL with the Halloween season active (local only) and
 * Playwright chromium. The export home (`DLSAuto-Головна.dc.html`) is served
 * from docs/design-export by a tiny static server (support.js + dc-imports).
 *
 * Determinism: Math.random is pinned to 0.5 in both pages (init script), so the
 * export and the build fly the same paths; every running animation is then
 * paused and seeked to the same time — key moments of the burst. The flap is a
 * CSS animation and is seeked too. The burst's removal timer is dropped for
 * these frames (wall time ≠ seeked time). Also checks: reduced motion → no bats; the
 * layer is gone after the burst.
 *
 * Output: docs/stages/halloween/compare/<width>-<ms>-{export,built}.png
 */
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { join, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(join(ROOT, 'node_modules/'))
const { chromium } = require('@playwright/test')
const EXPORT_DIR = join(ROOT, 'docs/design-export')
const OUT = join(ROOT, 'docs/stages/halloween/compare')
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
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
const EXPORT_URL = `http://127.0.0.1:${PORT}/${encodeURIComponent('DLSAuto-Головна.dc.html')}`

const WIDTHS = [
  { w: 390, h: 844 },
  { w: 1280, h: 800 },
]
const MOMENTS = [300, 1200, 2400, 4000]

// The bat elements of each page: export — divs whose child svg has viewBox
// 0 0 100 40 inside a fixed layer; build — `.dls-bat`.
const BAT_SEL = {
  export: 'svg[viewBox="0 0 100 40"]',
  built: '.dls-bat svg',
}

async function seek(page, ms) {
  await page.evaluate((t) => {
    for (const a of document.getAnimations()) {
      a.pause()
      a.currentTime = t
    }
  }, ms)
  await page.waitForTimeout(100)
}

const browser = await chromium.launch()
await mkdir(OUT, { recursive: true })
const report = []
const rects = {}

for (const { w, h } of WIDTHS) {
  for (const kind of ['export', 'built']) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } })
    await ctx.addInitScript(() => {
      Math.random = () => 0.5
      // The layer-removal timer (max delay + duration + 100 ms ≈ 5.15 s here)
      // runs on wall time; the export mounts before `load` and its heavy page
      // can outlive it. Frames are seeked, so drop that one timer on both sides.
      const st = window.setTimeout
      window.setTimeout = (fn, ms, ...rest) => (ms > 3000 && ms < 8000 ? 0 : st(fn, ms, ...rest))
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(180000)
    await page.goto(kind === 'export' ? EXPORT_URL : `${BASE_URL}/`, { waitUntil: 'load' })
    await page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((e) => e.remove()))
    await page.waitForSelector(BAT_SEL[kind], { state: 'attached', timeout: 180000 })
    const n = await page.locator(BAT_SEL[kind]).count()
    report.push(`${w} ${kind}: ${n} bats`)
    for (const ms of MOMENTS) {
      await seek(page, ms)
      await page.screenshot({ path: join(OUT, `${w}-${String(ms).padStart(4, '0')}-${kind}.png`) })
      rects[`${w}-${ms}-${kind}`] = await page.$$eval(BAT_SEL[kind], (els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect()
          const o = getComputedStyle(el.parentElement).opacity
          return [r.x, r.y, r.width, r.height, Number(o)]
        }),
      )
    }
    await ctx.close()
  }

  for (const ms of MOMENTS) {
    const a = rects[`${w}-${ms}-export`]
    const b = rects[`${w}-${ms}-built`]
    let d = 0
    a.forEach((ra, i) => ra.forEach((v, k) => (d = Math.max(d, Math.abs(v - b[i][k])))))
    report.push(`${w} @${ms}ms: max deviation of bat box/opacity export↔built ${d.toFixed(2)}`)
  }

  // Natural (random) run of the build: the layer exists, then is removed.
  {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } })
    const page = await ctx.newPage()
    page.setDefaultTimeout(180000)
    await page.goto(`${BASE_URL}/`, { waitUntil: 'load' })
    await page.waitForSelector('.dls-bats', { state: 'attached', timeout: 180000 })
    const z = await page.$eval('.dls-bats', (el) => getComputedStyle(el).zIndex)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: join(OUT, `${w}-random-built.png`) })
    await page.waitForSelector('.dls-bats', { state: 'detached', timeout: 8000 })
    report.push(`${w} built random: z-index ${z}, layer removed after the burst`)
    await ctx.close()
  }

  // Reduced motion → no bats.
  {
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      reducedMotion: 'reduce',
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(180000)
    await page.goto(`${BASE_URL}/`, { waitUntil: 'load' })
    await page.waitForTimeout(2500)
    const n = await page.locator('.dls-bats').count()
    report.push(`${w} built reduced-motion: layers ${n}`)
    await ctx.close()
  }
}

await browser.close()
server.close()
console.log(report.join('\n'))
