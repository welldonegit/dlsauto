/**
 * Доводка 1, шаг 2 — футер «до / после» на 390 и 1280.
 *   BASE_URL=http://172.19.0.1:3000 node docs/stages/polish1/shot-footer.mjs before|after
 * Runs inside mcr.microsoft.com/playwright with /workspaces/dlsauto mounted.
 */
import { createRequire } from 'node:module'
const require = createRequire('/workspaces/dlsauto/node_modules/')
const { chromium } = require('@playwright/test')
const BASE = process.env.BASE_URL || 'http://localhost:3000'
const tag = process.argv[2] || 'before'
const OUT = '/workspaces/dlsauto/docs/stages/polish1/compare'
const browser = await chromium.launch()
for (const width of [390, 1280]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  await page.goto(`${BASE}/contacts`, { waitUntil: 'networkidle', timeout: 180000 })
  const footer = page.locator('footer').last()
  await footer.scrollIntoViewIfNeeded()
  await page.waitForTimeout(800)
  await footer.screenshot({ path: `${OUT}/footer-${width}-${tag}.png` })
  const links = await footer.locator('a').evaluateAll((as) => as.map((a) => `${a.textContent?.trim()} → ${a.getAttribute('href')}`))
  console.log(width, links.length, 'links;', links.filter((l) => l.endsWith('→ #')).join(' | '))
  if (width === 390) {
    // the mobile accordion: open «Марки» and «Покупцям» to show their items
    // (forced: a click in headless dev does not toggle it — CLAUDE.md)
    await footer.evaluate((f) => {
      for (const b of f.querySelectorAll('button[aria-expanded]')) {
        if (!['Марки', 'Покупцям'].includes(b.textContent?.trim() ?? '')) continue
        const panel = b.nextElementSibling
        panel.style.transition = 'none'
        panel.style.gridTemplateRows = '1fr'
        panel.style.opacity = '1'
      }
    })
    await page.waitForTimeout(300)
    await footer.screenshot({ path: `${OUT}/footer-390-open-${tag}.png` })
  }
  await page.close()
}
await browser.close()
