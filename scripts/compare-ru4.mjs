/**
 * STAGE_RU_4 — pixel comparison of two screenshot folders (same file names):
 *   node scripts/compare-ru4.mjs <dirA> <dirB> [diffDir]
 * ImageMagick `compare -metric AE` (no npm dependency; the devcontainer has it).
 * Prints one line per pair: differing pixels, or a size mismatch. Exit 1 if any
 * pair differs.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import path from 'node:path'

const [a, b, diffDir] = process.argv.slice(2)
if (!a || !b) {
  console.error('usage: compare-ru4.mjs <dirA> <dirB> [diffDir]')
  process.exit(2)
}
if (diffDir) mkdirSync(diffDir, { recursive: true })
const size = (f) =>
  spawnSync('identify', ['-format', '%wx%h', f], { encoding: 'utf8' }).stdout.trim()
let bad = 0
let n = 0
for (const f of readdirSync(a)
  .filter((x) => x.endsWith('.png'))
  .sort()) {
  const fa = path.join(a, f)
  const fb = path.join(b, f)
  if (!existsSync(fb)) {
    console.log(`MISSING  ${f}`)
    bad++
    continue
  }
  n++
  const sa = size(fa)
  const sb = size(fb)
  if (sa !== sb) {
    console.log(`SIZE     ${f}  ${sa} ≠ ${sb}`)
    bad++
    continue
  }
  const out = diffDir ? path.join(diffDir, f) : 'null:'
  const r = spawnSync('compare', ['-metric', 'AE', fa, fb, out], { encoding: 'utf8' })
  const px = Number(String(r.stderr).trim().split(/\s/)[0])
  if (px > 0) bad++
  console.log(`${px > 0 ? 'DIFF' : 'same'}     ${f}  ${px} px`)
}
console.log(`${n} pairs, ${bad} differ`)
process.exit(bad ? 1 : 0)
