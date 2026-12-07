/** Render the DLSCatalog export and measure the price slider thumbs vs. their clipping box. */
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
const require = createRequire('/workspaces/dlsauto/node_modules/')
const { chromium } = require('@playwright/test')
const ROOT = '/workspaces/dlsauto/docs/design-export'
const OUT = '/workspaces/dlsauto/docs/stages/stage_walk_5'
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' }
const srv = createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    const b = await readFile(join(ROOT, p))
    res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' }); res.end(b)
  } catch { res.writeHead(404); res.end() }
}).listen(8099)
const browser = await chromium.launch()
for (const w of [1280, 390]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  await page.goto('http://127.0.0.1:8099/DLSCatalog.dc.html', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  if (w < 1024) {
    const btn = page.getByRole('button', { name: /Фільтри/ }).first()
    await btn.click().catch(() => {})
    await page.waitForTimeout(800)
  }
  const m = await page.evaluate(() => {
    const th = [...document.querySelectorAll('[role=slider]')]
    return th.map((t) => {
      const r = t.getBoundingClientRect()
      let clip = t.parentElement
      while (clip && getComputedStyle(clip).overflow !== 'hidden' && getComputedStyle(clip).overflowX !== 'hidden') clip = clip.parentElement
      const c = clip?.getBoundingClientRect()
      return { label: t.getAttribute('aria-label'), left: r.left, right: r.right, clipLeft: c?.left, clipRight: c?.right, hiddenPx: c ? Math.max(0, c.left - r.left) + Math.max(0, r.right - c.right) : null }
    })
  })
  console.log(w, JSON.stringify(m))
  const track = page.locator('[role=slider]').first().locator('xpath=../..')
  await track.screenshot({ path: join(OUT, `export-slider-${w}.png`) })
  await ctx.close()
}
await browser.close(); srv.close()
