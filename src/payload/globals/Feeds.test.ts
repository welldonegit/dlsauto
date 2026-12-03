import type { PayloadRequest } from 'payload'
import { describe, expect, it } from 'vitest'

import { generateFeedKey, isFeedPlatform, isStaff } from '@/lib/feeds/platforms'

import { Feeds, forbidUnlessStaff } from './Feeds'

const req = (user: unknown) => ({ user }) as unknown as PayloadRequest
type AccessFn = (args: { req: PayloadRequest }) => unknown

describe('feeds global — staff only (STAGE_FEEDS_1)', () => {
  it('guests cannot read or update the global', () => {
    const read = Feeds.access?.read as AccessFn
    const update = Feeds.access?.update as AccessFn
    expect(read({ req: req(null) })).toBe(false)
    expect(update({ req: req(null) })).toBe(false)
    expect(read({ req: req({ role: 'manager' }) })).toBe(true)
    expect(read({ req: req({ role: 'admin' }) })).toBe(true)
  })

  it('every feeds endpoint answers 403 to a guest', async () => {
    for (const ep of Feeds.endpoints || []) {
      const res = await ep.handler(req(null))
      expect(res.status, ep.path).toBe(403)
    }
    expect(forbidUnlessStaff(req({ role: 'manager' }))).toBeNull()
    expect(forbidUnlessStaff(req({ role: 'other' }))?.status).toBe(403)
  })

  it('staff = admin or manager', () => {
    expect(isStaff({ role: 'admin' })).toBe(true)
    expect(isStaff({ role: 'manager' })).toBe(true)
    expect(isStaff({ role: 'guest' })).toBe(false)
    expect(isStaff(null)).toBe(false)
  })

  it('a feed key is random, url-safe and ≥ 32 characters', () => {
    const a = generateFeedKey()
    const b = generateFeedKey()
    expect(a).not.toBe(b)
    expect(a.length).toBeGreaterThanOrEqual(32)
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/)
  })

  it('platforms', () => {
    expect(isFeedPlatform('prom')).toBe(true)
    expect(isFeedPlatform('olx')).toBe(false)
  })
})
