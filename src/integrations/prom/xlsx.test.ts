import { describe, expect, it } from 'vitest'

import { decodeEntities } from './xlsx'

describe('decodeEntities', () => {
  it('decodes the HTML entities present in the Prom export', () => {
    // ndash/mdash/bull/rsquo/times are the names actually found in descriptions
    // and names; fast-xml-parser leaves them literal, so they must be mapped.
    expect(decodeEntities('1990&ndash;2000')).toBe('1990–2000')
    expect(decodeEntities('опис &mdash; деталь')).toBe('опис — деталь')
    expect(decodeEntities('&bull; пункт')).toBe('• пункт')
    expect(decodeEntities('кришка дв&rsquo;игуна')).toBe('кришка дв’игуна')
    expect(decodeEntities('12&times;1.5')).toBe('12×1.5')
  })

  it('decodes the XML set and numeric references', () => {
    expect(decodeEntities('A &amp; B')).toBe('A & B')
    expect(decodeEntities('&quot;цитата&quot;')).toBe('"цитата"')
    expect(decodeEntities('&#1050;&#x41;')).toBe('КA')
  })

  it('leaves unknown entities and plain text untouched', () => {
    expect(decodeEntities('no entities here')).toBe('no entities here')
    expect(decodeEntities('&unknownthing;')).toBe('&unknownthing;')
  })
})
