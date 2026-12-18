import { describe, expect, it } from 'vitest'

import { pageBlocks, pageBlocksFilter, SITE_BLOCK_SLUGS } from './index'

type Args = Parameters<typeof pageBlocksFilter>[0]
const run = (layout: unknown) =>
  (pageBlocksFilter as (a: Args) => string[])({ siblingData: { layout } } as unknown as Args)

describe('pageBlocksFilter («Додати Блок»)', () => {
  it('offers only blocks the site renders on a new page', () => {
    const allowed = run(undefined)
    expect(allowed.sort()).toEqual([...SITE_BLOCK_SLUGS].sort())
    for (const hidden of ['services', 'contactsBlock', 'richText']) {
      expect(allowed).not.toContain(hidden)
    }
  })

  it('keeps a block type already in the layout (legal page, seeded «Контакти»)', () => {
    expect(run([{ blockType: 'richText' }])).toContain('richText')
    expect(run([{ blockType: 'contactsBlock' }, { blockType: 'hero' }])).toContain('contactsBlock')
  })

  it('names only existing block types', () => {
    const slugs = new Set(pageBlocks.map((b) => b.slug))
    for (const s of SITE_BLOCK_SLUGS) expect(slugs.has(s)).toBe(true)
  })
})
