/**
 * Stage 3c «Ревалидация и отзывы» — screenshots of the product-page «Відгуки
 * покупців» block (built, at 390/1280/1536/1920) against the DLSReviews export,
 * plus a quick-view shot showing the «Опис» heading (P3).
 *
 *   BASE_URL=http://localhost:3000 node scripts/shot-reviews.mjs
 */
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { join, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EXPORT_DIR = join(ROOT, 'docs/design-export')
const OUT = join(ROOT, 'docs/stages/stage3c/compare/reviews')
const BASE = process.env.BASE_URL || 'http://localhost:3000'
const PRODUCT = '/product/dysky-r16-6x139-7-toyota-hilux-dls-3c-125-DLS-3C-125'
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}
const server = createServer(async (req, res) => {
  try {
    const url = decodeURIComponent((req.url || '/').split('?')[0])
    const body = await readFile(join(EXPORT_DIR, url === '/' ? 'index.html' : url))
    res.writeHead(200, { 'content-type': TYPES[extname(url)] || 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end('nf')
  }
})
await new Promise((r) => server.listen(0, r))
const PORT = server.address().port

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch()

// Built reviews block at four widths (element shot of the section).
for (const w of [390, 1280, 1536, 1920]) {
  const page = await browser.newPage({ viewport: { width: w, height: 1000 }, deviceScaleFactor: 1 })
  try {
    await page.goto(`${BASE}${PRODUCT}`, { waitUntil: 'networkidle', timeout: 25000 })
  } catch {
    await page.waitForTimeout(1500)
  }
  const el = page.locator('[aria-label="Відгуки покупців"]').first()
  await el.scrollIntoViewIfNeeded()
  await page.waitForTimeout(500)
  await el.screenshot({ path: join(OUT, `reviews-built-${w}.png`) })
  console.log('shot reviews-built', w)
  await page.close()
}

// Export reference (DLSReviews) at 1280.
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
  try {
    await page.goto(`http://127.0.0.1:${PORT}/${encodeURIComponent('DLSReviews.dc.html')}`, {
      waitUntil: 'networkidle',
      timeout: 25000,
    })
  } catch {
    await page.waitForTimeout(1500)
  }
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(OUT, 'reviews-export-1280.png'), fullPage: true })
  console.log('shot reviews-export 1280')
  await page.close()
}

// Quick-view showing «Опис» (P3).
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
  try {
    await page.goto(`${BASE}/catalog`, { waitUntil: 'networkidle', timeout: 25000 })
  } catch {
    await page.waitForTimeout(1500)
  }
  await page.locator('button[aria-label="Швидкий перегляд"]').first().click()
  await page.waitForTimeout(900)
  await page.screenshot({ path: join(OUT, 'quickview-opys-1280.png') })
  console.log('shot quickview-opys 1280')
  await page.close()
}

await browser.close()
server.close()
console.log('done → docs/stages/stage3c/compare/reviews/')
