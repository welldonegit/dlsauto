import { describe, expect, it } from 'vitest'

import { pickerHref } from './pickerHref'

describe('pickerHref — home first-screen picker (owner 07.12)', () => {
  it('part + brand + model → /search narrowed to that exact generation', () => {
    const href = pickerHref({
      prefix: '',
      brand: 'nissan',
      model: 'navara-d40-2005',
      query: ' фара ліва ',
    })
    expect(href).toBe(
      '/search?q=%D1%84%D0%B0%D1%80%D0%B0+%D0%BB%D1%96%D0%B2%D0%B0&brand=nissan&model=navara-d40-2005',
    )
    const u = new URL(href!, 'https://x')
    expect(u.searchParams.get('q')).toBe('фара ліва')
    expect(u.searchParams.get('model')).toBe('navara-d40-2005')
  })

  it('part + brand only → /search with the brand filter', () => {
    expect(pickerHref({ prefix: '/ru', brand: 'ford', query: 'генератор' })).toBe(
      '/ru/search?q=%D0%B3%D0%B5%D0%BD%D0%B5%D1%80%D0%B0%D1%82%D0%BE%D1%80&brand=ford',
    )
  })

  it('no part + model → the model page, no ?q=', () => {
    expect(pickerHref({ prefix: '', brand: 'ford', model: 'ranger-2006', query: '  ' })).toBe(
      '/brand/ford/ranger-2006',
    )
  })

  it('no part + brand only → the brand page, no ?q=', () => {
    expect(pickerHref({ prefix: '', brand: 'ford' })).toBe('/brand/ford')
  })

  it('no brand → nothing (button disabled)', () => {
    expect(pickerHref({ prefix: '', query: 'фара' })).toBeNull()
  })
})
