import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * Side-effect module for scripts that call data-layer readers built on
 * `unstable_cache` (regression snapshot, batch 26). Outside the Next server:
 *  - Next's request storage needs `globalThis.AsyncLocalStorage` (the server sets it);
 *  - `unstable_cache` needs an incremental cache — a pass-through one here:
 *    nothing stored, every read goes to the database.
 * Import it FIRST, before anything that loads `next`.
 */
const g = globalThis as unknown as { AsyncLocalStorage?: unknown; __incrementalCache?: unknown }
g.AsyncLocalStorage ??= AsyncLocalStorage
g.__incrementalCache ??= {
  isOnDemandRevalidate: false,
  generateSimpleCacheKey: async (key: string) => key,
  get: async () => null,
  set: async () => {},
}
