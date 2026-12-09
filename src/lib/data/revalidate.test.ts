import { beforeEach, describe, expect, it, vi } from 'vitest'

const revalidateTag = vi.fn()
vi.mock('next/cache', () => ({ revalidateTag: (...a: unknown[]) => revalidateTag(...a) }))

import {
  afterWriteRevalidate,
  globalRevalidate,
  MEDIA_EMBEDDING_TAGS,
  mediaRevalidate,
  pageTag,
  productTag,
  TAG,
} from './revalidate'

/**
 * Cache revalidation (ADR 006). Every collection/global whose data is shown on
 * the front is wired through these factories in payload.config. A write must fire
 * `revalidateTag(tag, { expire: 0 })` — the `{ expire: 0 }` profile is *immediate*
 * invalidation (next read recomputes), not the stale-while-revalidate of `'max'`,
 * so an edit is live on the very first request (no restart) and a sold part never
 * looks in-stock for one request (Р28/§6, ADR 0009). These lock that in.
 */
const IMMEDIATE = { expire: 0 }

describe('revalidate — hooks fire immediate invalidation', () => {
  beforeEach(() => revalidateTag.mockReset())

  it('afterChange revalidates the base tag immediately', async () => {
    const { afterChange } = afterWriteRevalidate(TAG.categories)
    await afterChange({ doc: { id: 1 } } as never)
    expect(revalidateTag).toHaveBeenCalledWith(TAG.categories, IMMEDIATE)
    expect(revalidateTag).toHaveBeenCalledTimes(1)
  })

  it('afterDelete revalidates the base tag immediately', async () => {
    const { afterDelete } = afterWriteRevalidate(TAG.brands)
    await afterDelete({ doc: { id: 1 } } as never)
    expect(revalidateTag).toHaveBeenCalledWith(TAG.brands, IMMEDIATE)
  })

  it('also fires per-doc tags (products → product:<slug>)', async () => {
    const { afterChange } = afterWriteRevalidate(TAG.products, (d) =>
      d.slug ? [productTag(d.slug)] : [],
    )
    await afterChange({ doc: { id: 1, slug: 'fara-ranger' } } as never)
    expect(revalidateTag).toHaveBeenCalledWith(TAG.products, IMMEDIATE)
    expect(revalidateTag).toHaveBeenCalledWith(productTag('fara-ranger'), IMMEDIATE)
  })

  it('pages fire page:<slug> alongside the pages tag', async () => {
    const { afterChange } = afterWriteRevalidate(TAG.pages, (d) =>
      d.slug ? [pageTag(d.slug)] : [],
    )
    await afterChange({ doc: { id: 1, slug: 'home' } } as never)
    expect(revalidateTag).toHaveBeenCalledWith(TAG.pages, IMMEDIATE)
    expect(revalidateTag).toHaveBeenCalledWith(pageTag('home'), IMMEDIATE)
  })

  it('global (settings) afterChange revalidates the settings tag immediately', async () => {
    const hook = globalRevalidate(TAG.settings)
    await hook({ doc: { id: 1 } } as never)
    expect(revalidateTag).toHaveBeenCalledWith(TAG.settings, IMMEDIATE)
  })

  it('every tag is a non-empty slug (no typos reach revalidateTag)', () => {
    for (const tag of Object.values(TAG)) expect(tag).toMatch(/^[a-z-]+$/)
  })
})

describe('media edits drop the caches that embed media (STAGE_SPEED_20)', () => {
  beforeEach(() => revalidateTag.mockReset())

  it('update of an existing media → every embedding tag, immediately', async () => {
    await mediaRevalidate({ doc: { id: 1 }, operation: 'update' } as never)
    for (const t of MEDIA_EMBEDDING_TAGS) expect(revalidateTag).toHaveBeenCalledWith(t, IMMEDIATE)
    expect(revalidateTag).toHaveBeenCalledTimes(MEDIA_EMBEDDING_TAGS.length)
    expect(MEDIA_EMBEDDING_TAGS).toContain(TAG.products)
  })

  it('a new upload drops nothing (not referenced yet)', async () => {
    await mediaRevalidate({ doc: { id: 1 }, operation: 'create' } as never)
    expect(revalidateTag).not.toHaveBeenCalled()
  })
})
