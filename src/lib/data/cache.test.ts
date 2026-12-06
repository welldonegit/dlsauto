import { describe, expect, it, vi } from 'vitest'

/**
 * cachedRead (render fix A3, 06.12): identical reads within one render share a
 * promise; omitted args take the read's defaults so `f()` and `f('uk')` are one
 * cache key; outside a render (scripts, worker) every call goes through.
 */

// unstable_cache(fn, keyParts) → records the args each underlying call is keyed by.
const keyed: unknown[][] = []
vi.mock('next/cache', () => ({
  unstable_cache:
    (fn: (...a: unknown[]) => Promise<unknown>) =>
    (...a: unknown[]) => {
      keyed.push(a)
      return fn(...a)
    },
}))

describe('canonicalArgs', async () => {
  const { canonicalArgs } = await import('./cache')
  it('fills omitted args with defaults and trims trailing undefined', () => {
    expect(canonicalArgs([], ['uk'])).toEqual(['uk'])
    expect(canonicalArgs(['ru'], ['uk'])).toEqual(['ru'])
    expect(canonicalArgs(['ford'], [undefined, 'uk'])).toEqual(['ford', 'uk'])
    expect(canonicalArgs(['suv', undefined, 12], [undefined, 'uk', 24])).toEqual(['suv', 'uk', 12])
    expect(canonicalArgs([], [])).toEqual([])
    expect(canonicalArgs([{ a: 1 }], [])).toEqual([{ a: 1 }])
  })
})

describe('cachedRead outside a render (plain React: no request scope)', async () => {
  const { cachedRead } = await import('./cache')
  it('calls through every time and keys f() like f("uk")', async () => {
    keyed.length = 0
    const fn = vi.fn(async (locale: string = 'uk') => `settings:${locale}`)
    const read = cachedRead(fn, ['settings'], { tags: ['settings'] }, ['uk'])
    expect(await read()).toBe('settings:uk')
    expect(await read('uk')).toBe('settings:uk')
    expect(await read('ru')).toBe('settings:ru')
    expect(fn).toHaveBeenCalledTimes(3) // no dedupe outside a render — behaviour as before
    expect(keyed).toEqual([['uk'], ['uk'], ['ru']]) // f() and f('uk') → same key
  })
})

describe('cachedRead inside one render', () => {
  it('shares one promise between identical calls (incl. f() and f("uk"))', async () => {
    vi.resetModules()
    // React cache() inside a render = one memo per request; simulate one request.
    vi.doMock('react', () => ({
      cache: (factory: () => unknown) => {
        let made = false
        let value: unknown
        return () => {
          if (!made) {
            made = true
            value = factory()
          }
          return value
        }
      },
    }))
    const { cachedRead } = await import('./cache')
    keyed.length = 0
    const fn = vi.fn(async (slug: string, locale: string = 'uk') => `${slug}:${locale}`)
    const read = cachedRead(fn, ['models-by-brand'], { tags: ['models'] }, [undefined, 'uk'])
    const [a, b, c, d] = await Promise.all([
      read('ford'),
      read('ford', 'uk'),
      read('ford'),
      read('nissan'),
    ])
    expect([a, b, c, d]).toEqual(['ford:uk', 'ford:uk', 'ford:uk', 'nissan:uk'])
    expect(fn).toHaveBeenCalledTimes(2) // ford once, nissan once
    vi.doUnmock('react')
  })
})
