import { describe, expect, it } from 'vitest'

import ru from './ru.json'
import uk from './uk.json'

/**
 * UI dictionaries (STAGE_RU_4): every UI string lives in both languages under
 * the same key, and the ru dictionary carries no Ukrainian-only letters.
 */

/** Leaves as [path, value]; arrays (plural forms, weekdays) by index. */
function flatten(tree: object, prefix = ''): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]: [string, unknown]) =>
    typeof v === 'string'
      ? [[prefix + k, v] as [string, string]]
      : flatten(v as object, prefix + k + '.'),
  )
}

const ukFlat = flatten(uk)
const ruFlat = flatten(ru)

/**
 * ru strings allowed to keep і/ї/є/ґ, with the reason. Empty today; an entry is
 * added only with the owner's agreement (e.g. a Ukrainian proper name).
 */
const RU_UK_LETTERS_ALLOWED: Record<string, string> = {}

describe('i18n dictionaries', () => {
  it('uk and ru have the same set of keys', () => {
    const ukKeys = ukFlat.map(([k]) => k).sort()
    const ruKeys = ruFlat.map(([k]) => k).sort()
    expect(ruKeys.filter((k) => !ukKeys.includes(k))).toEqual([])
    expect(ukKeys.filter((k) => !ruKeys.includes(k))).toEqual([])
  })

  it('ru is empty only where uk is (slot 0 of the 1-based weekday arrays)', () => {
    const ukMap = new Map(ukFlat)
    const bad = ruFlat
      .filter(([k, v]) => !v.trim() !== !(ukMap.get(k) ?? '').trim())
      .map(([k]) => k)
    expect(bad).toEqual([])
  })

  it('ru has no і/ї/є/ґ (outside the reasoned allow-list)', () => {
    const bad = ruFlat
      .filter(([k, v]) => /[іїєґІЇЄҐ]/.test(v) && !(k in RU_UK_LETTERS_ALLOWED))
      .map(([k, v]) => `${k}: ${v}`)
    expect(bad).toEqual([])
  })

  it('placeholders match between uk and ru', () => {
    const ruMap = new Map(ruFlat)
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',')
    const diff = ukFlat.filter(([k, v]) => ph(v) !== ph(ruMap.get(k) ?? '')).map(([k]) => k)
    expect(diff).toEqual([])
  })
})
