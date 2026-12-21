import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  availability,
  IN_STOCK_WHERE,
  isPublicLifecycle,
  PUBLIC_LIFECYCLE_SQL,
  VISIBLE_WHERE,
} from './availability'

/**
 * Guard of the public predicate (batch 26, ARCH §2.3). A new product is seen on
 * the site only once opened (`lifecycle` legacy / open). Every public read
 * spreads `IN_STOCK_WHERE` or `VISIBLE_WHERE`; a status-only filter written
 * anywhere else would show a draft or a product awaiting KeyCRM. This test
 * fails on such a filter outside the allowed files — add the predicate, or,
 * for a non-public read, the file to the list below with the reason.
 */

const ROOT = join(__dirname, '..', '..')

/** Files allowed to filter by status directly, with the reason. */
const ALLOWED: Record<string, string> = {
  'lib/rules/availability.ts': 'the predicates themselves',
  // Raw SQL with the life-cycle clause (checked below).
  'lib/data/index.ts': 'getInStockCounts — IN_STOCK_WHERE in SQL, with the life cycle',
  'lib/reserve.ts': 'checkout reserve — with the life cycle (purchase closed on the server)',
  'lib/data/feeds.ts': 'Google feed pre-filter `status = in_stock` next to VISIBLE_WHERE',
  // Not public.
  'worker/keycrm.ts': 'KeyCRM reconcile and Р84 selection (service reads)',
}

/** Raw-SQL files must carry the life-cycle clause. */
const SQL_FILES = ['lib/data/index.ts', 'lib/reserve.ts']

const PATTERNS: RegExp[] = [
  /not_equals:\s*['"]hidden['"]/,
  /status:\s*\{\s*equals:\s*['"]in_stock['"]/,
  /status\s*(<>|!=|=)\s*'(hidden|in_stock)'/,
]

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name === 'node_modules' || name === 'migrations') continue
      walk(p, out)
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(p)
    }
  }
  return out
}

describe('public predicate guard (batch 26)', () => {
  // Reads every .ts/.tsx under src synchronously (~460 files, 2.4 MB): 0.13 s
  // alone, 0.5–1.5 s in the full parallel run, once 5.2 s under extra load —
  // timed out at the 5 s default. 15 s (owner 21.12, STAGE_RU_5B step 6).
  it('no status-only public filter outside the allowed files', () => {
    const offenders: string[] = []
    for (const file of walk(ROOT)) {
      const rel = relative(ROOT, file).replace(/\\/g, '/')
      if (rel in ALLOWED) continue
      const text = readFileSync(file, 'utf8')
      text.split('\n').forEach((line, i) => {
        if (PATTERNS.some((re) => re.test(line))) offenders.push(`${rel}:${i + 1}: ${line.trim()}`)
      })
    }
    expect(offenders).toEqual([])
  }, 15_000)

  it('raw SQL reads carry the life-cycle clause', () => {
    for (const rel of SQL_FILES) {
      expect(readFileSync(join(ROOT, rel), 'utf8'), rel).toContain(PUBLIC_LIFECYCLE_SQL)
    }
  })

  it('both predicates carry the life cycle; drafts and awaiting are hidden', () => {
    const lc = { lifecycle: { in: ['legacy', 'open'] } }
    expect(IN_STOCK_WHERE).toContainEqual(lc)
    expect(VISIBLE_WHERE).toContainEqual(lc)
    expect(VISIBLE_WHERE).toContainEqual({ status: { not_equals: 'hidden' } })
    for (const lifecycle of ['draft', 'awaiting_keycrm'] as const) {
      expect(availability({ status: 'in_stock', quantity: 1, lifecycle })).toBe('hidden')
      expect(isPublicLifecycle(lifecycle)).toBe(false)
    }
    for (const lifecycle of ['legacy', 'open', null, undefined] as const) {
      expect(availability({ status: 'in_stock', quantity: 1, lifecycle })).toBe('in_stock')
    }
  })
})
