/**
 * CI guard: no literal px or hex colours in src/components.
 *
 * Components must style only through design tokens — var(--token) or
 * token-bound Tailwind utilities. Raw `16px` / `#1E232B` means a value escaped
 * the token layer. SVG geometry (viewBox, path `d`, stroke-width numbers,
 * width/height attrs) is exempt — that is icon shape, not styling.
 *
 * Also (STAGE_RU_4): no Cyrillic string literals in src/components and
 * src/app/(frontend). UI text goes only through the dictionaries
 * src/i18n/{uk,ru}.json, in both languages. Comments and *.test.ts(x) are not
 * checked; the allow-list below names each exception with its reason.
 *
 *   node scripts/check-no-literals.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIR = join(ROOT, 'src/components')

/** Walk .ts/.tsx files. */
function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (/\.(tsx?|css)$/.test(entry)) out.push(p)
  }
  return out
}

const PX = /(?<![\w.#-])\d*\.?\d+px\b/
const HEX = /#[0-9a-fA-F]{3,8}\b/

const violations = []
let files = []
try {
  files = walk(DIR)
} catch {
  // No components yet — nothing to check.
}

for (const file of files) {
  const raw = readFileSync(file, 'utf8')
  // Drop block comments (/* … */) and JSX comments so doc text can mention px/hex.
  const noBlocks = raw.replace(/\/\*[\s\S]*?\*\//g, '')
  const lines = noBlocks.split('\n')
  lines.forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '') // strip line comments
    if (/^\s*\*/.test(line)) return // jsdoc continuation line
    // Strip obvious SVG geometry so icon shapes don't trip the check.
    const isSvgGeom =
      /\b(viewBox|d|cx|cy|r|x|y|x1|x2|y1|y2|points|width|height|strokeWidth|stroke-width)\s*[=:]/.test(
        code,
      )
    const stripped = code.replace(/\bvar\(--[a-z0-9-]+\)/gi, '')
    if (HEX.test(stripped)) violations.push(`${file}:${i + 1}  hex  ${line.trim()}`)
    if (!isSvgGeom && PX.test(stripped)) violations.push(`${file}:${i + 1}  px   ${line.trim()}`)
  })
}

// ------------------------------------------------- Cyrillic UI literals
const CYR = /[А-Яа-яЁёІіЇїЄєҐґʼ’]/
const UI_DIRS = ['src/components', 'src/app/(frontend)']

/**
 * Allowed Cyrillic literals: file (from the repo root) + an optional line
 * pattern; no pattern = the whole file. Add an entry only with the owner's
 * agreement and a reason.
 */
const CYR_ALLOW = [
  {
    file: 'src/app/(frontend)/[locale]/ui/UiShowcase.tsx',
    reason: 'design-system showcase /ui — internal page, not a storefront page (owner 21.12)',
  },
  {
    file: 'src/app/(frontend)/[locale]/checkout/actions.ts',
    line: /^\s*(np|pickup|card|cod|account|prepayment): '/,
    reason: "delivery/payment labels for the manager's Telegram and emails — always uk",
  },
  {
    file: 'src/components/blocks/LegalPage.tsx',
    line: /\[гр\]\\\.\$\/u/,
    reason: 'regex dropping the «р.»/«г.» year suffix of Intl date output, not UI text',
  },
]

function walkTs(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) out.push(...walkTs(p))
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(p)
  }
  return out
}

const cyrViolations = []
let uiFiles = []
for (const d of UI_DIRS) uiFiles.push(...walkTs(join(ROOT, d)))
for (const file of uiFiles) {
  const rel = relative(ROOT, file)
  const allow = CYR_ALLOW.filter((a) => a.file === rel)
  if (allow.some((a) => !a.line)) continue
  // Blank block/JSX comments but keep line numbers.
  const raw = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) =>
    m.replace(/[^\n]/g, ' '),
  )
  raw.split('\n').forEach((line, i) => {
    const code = line.replace(/(^|[^:'"`])\/\/.*$/, '$1') // line comment, not «https://»
    if (!CYR.test(code)) return
    if (allow.some((a) => a.line.test(line))) return
    cyrViolations.push(`${rel}:${i + 1}  ${line.trim()}`)
  })
}

if (violations.length) {
  console.error('✖ literal px/hex found in src/components (use design tokens):\n')
  for (const v of violations) console.error('  ' + v)
}
if (cyrViolations.length) {
  console.error(
    '✖ Cyrillic literal in UI code — move it to src/i18n/{uk,ru}.json (both languages):\n',
  )
  for (const v of cyrViolations) console.error('  ' + v)
}
if (violations.length || cyrViolations.length) process.exit(1)
console.log(`✓ no literal px/hex in src/components (${files.length} files checked)`)
console.log(`✓ no Cyrillic UI literals outside the dictionaries (${uiFiles.length} files checked)`)
