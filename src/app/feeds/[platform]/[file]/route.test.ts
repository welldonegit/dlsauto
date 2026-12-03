import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { feedKeyMatches } from '@/lib/feeds/platforms'

const KEY = 'k'.repeat(43)

vi.mock('next/server', () => ({ connection: vi.fn(async () => undefined) }))
vi.mock('@/lib/data/feeds', () => ({
  getFeedLinkSettings: vi.fn(async (platform: string) => ({
    key: platform === 'google' ? KEY : null,
    newSince: null,
  })),
  getFeedDocument: vi.fn(async () => ({ xml: '<?xml version="1.0"?><rss/>', count: 7 })),
}))

const { GET } = await import('./route')
const data = await import('@/lib/data/feeds')

const call = (platform: string, file: string, query = '') =>
  GET(new Request(`https://dls.example/feeds/${platform}/${file}${query}`), {
    params: Promise.resolve({ platform, file }),
  })

describe('feed link route', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => vi.clearAllMocks())

  it('right key → the XML document, noindex, item count', async () => {
    const res = await call('google', `${KEY}.xml`)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/xml; charset=utf-8')
    expect(res.headers.get('X-Robots-Tag')).toContain('noindex')
    expect(res.headers.get('X-Feed-Items')).toBe('7')
    expect(res.headers.get('Content-Disposition')).toBeNull()
    expect(await res.text()).toContain('<rss/>')
  })

  it('?download=1 → attachment', async () => {
    const res = await call('google', `${KEY}.xml`, '?download=1')
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="google-feed.xml"')
  })

  it.each([
    ['google', 'wrong-key.xml'],
    ['google', `${KEY}x.xml`],
    ['google', `${KEY}.json`],
    ['google', KEY],
    ['prom', `${KEY}.xml`], // no key set for Prom
    ['keycrm', `${KEY}.xml`], // KeyCRM has no link
    ['other', `${KEY}.xml`],
  ])('%s/%s → 404 without building the feed', async (platform, file) => {
    const res = await call(platform, file)
    expect(res.status).toBe(404)
    expect(res.headers.get('X-Robots-Tag')).toContain('noindex')
    expect(data.getFeedDocument).not.toHaveBeenCalled()
  })
})

describe('feedKeyMatches', () => {
  it('equal only for the same key; never without a stored key', () => {
    expect(feedKeyMatches(KEY, KEY)).toBe(true)
    expect(feedKeyMatches(KEY.slice(1), KEY)).toBe(false)
    expect(feedKeyMatches('', KEY)).toBe(false)
    expect(feedKeyMatches('', null)).toBe(false)
    expect(feedKeyMatches(KEY, '')).toBe(false)
  })
})
