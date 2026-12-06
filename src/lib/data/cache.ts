import { unstable_cache } from 'next/cache'
import { cache } from 'react'

/**
 * A data-layer read (ADR 0006): `unstable_cache` keyed by `keyParts` + args and
 * invalidated by `tags`, plus two things `unstable_cache` does not do itself
 * (render fix A3, 06.12):
 *
 * 1. **One call per render.** The header, footer, `generateMetadata`, the layout
 *    and the blocks read the same data in parallel; on a cache miss each of those
 *    calls went to the DB on its own (68 `models-by-brand` misses on a cold home
 *    page instead of 17). Identical calls within one React render now share one
 *    promise (React `cache()` holds a per-request map). Outside a render — scripts,
 *    the worker, route handlers — React has no request scope and `cache()` calls
 *    straight through, so behaviour there is unchanged.
 * 2. **One meaning, one key.** `defaults` are the read's positional defaults;
 *    omitted (`undefined`) args are filled in before keying, so `f()` and `f('uk')`
 *    hit the same cache entry (they used to be two entries computed twice). Keep
 *    `defaults` equal to the function's own parameter defaults.
 *
 * The callers share the returned object within a render — never mutate a result
 * in place (copy before `.sort()` etc.); across requests every read is a fresh
 * copy from the data cache, as before.
 */
export function cachedRead<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  keyParts: string[],
  options: { tags: string[] },
  defaults: readonly unknown[] = [],
): (...args: A) => Promise<R> {
  const cached = unstable_cache(fn, keyParts, options)
  const perRender = cache(() => new Map<string, Promise<R>>())
  return (...args: A) => {
    const canon = canonicalArgs(args, defaults) as A
    const memo = perRender()
    const key = JSON.stringify(canon)
    let pending = memo.get(key)
    if (!pending) {
      pending = cached(...canon)
      memo.set(key, pending)
    }
    return pending
  }
}

/** Fill omitted (`undefined`) positional args with the read's defaults. */
export function canonicalArgs(args: readonly unknown[], defaults: readonly unknown[]): unknown[] {
  const n = Math.max(args.length, defaults.length)
  const out: unknown[] = []
  for (let i = 0; i < n; i++) out.push(args[i] === undefined ? defaults[i] : args[i])
  while (out.length && out[out.length - 1] === undefined) out.pop()
  return out
}
