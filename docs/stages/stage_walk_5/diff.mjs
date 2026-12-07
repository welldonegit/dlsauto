/** Pixel diff of PNG pairs inside Chromium (no pixelmatch in node_modules). */
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
const require = createRequire('/workspaces/dlsauto/node_modules/')
const { chromium } = require('@playwright/test')
const DIR = '/workspaces/dlsauto/docs/stages/stage_walk_5/'
const pairs = process.argv.slice(2).map((p) => p.split(':'))
const b = await chromium.launch()
const page = await b.newPage()
for (const [x, y] of pairs) {
  const [a, c] = await Promise.all([readFile(DIR + x), readFile(DIR + y)])
  const r = await page.evaluate(
    async ([a, c]) => {
      const load = async (s) => createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob())
      const [i1, i2] = await Promise.all([load(a), load(c)])
      if (i1.width !== i2.width || i1.height !== i2.height)
        return { size: [i1.width, i1.height, i2.width, i2.height] }
      const px = (i) => {
        const cv = new OffscreenCanvas(i.width, i.height)
        const ctx = cv.getContext('2d')
        ctx.drawImage(i, 0, 0)
        return ctx.getImageData(0, 0, i.width, i.height).data
      }
      const d1 = px(i1), d2 = px(i2)
      let n = 0
      for (let k = 0; k < d1.length; k += 4)
        if (d1[k] !== d2[k] || d1[k + 1] !== d2[k + 1] || d1[k + 2] !== d2[k + 2]) n++
      return { w: i1.width, h: i1.height, diffPx: n }
    },
    [a.toString('base64'), c.toString('base64')],
  )
  console.log(x, 'vs', y, JSON.stringify(r))
}
await b.close()
