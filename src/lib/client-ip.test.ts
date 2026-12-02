import { describe, expect, it } from 'vitest'

import { resolveClientIp } from './client-ip'

/** Build a case-insensitive header getter from a plain map. */
function headersOf(map: Record<string, string>): { get(name: string): string | null } {
  const lower = new Map(Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]))
  return { get: (name) => lower.get(name.toLowerCase()) ?? null }
}

describe('resolveClientIp', () => {
  it('ignores forwarded headers when no trusted proxy is configured (safe default)', () => {
    const h = headersOf({ 'x-forwarded-for': '1.2.3.4', 'x-real-ip': '5.6.7.8' })
    expect(resolveClientIp(h, { trustedHeader: '' })).toBe('unknown')
  })

  it('returns the trusted header value when configured', () => {
    const h = headersOf({ 'cf-connecting-ip': '203.0.113.9' })
    expect(resolveClientIp(h, { trustedHeader: 'cf-connecting-ip' })).toBe('203.0.113.9')
  })

  it('cannot be spoofed via a different header than the configured one', () => {
    // Attacker forges x-forwarded-for; edge sets cf-connecting-ip. We trust only
    // the configured header, so the forged XFF is never read.
    const h = headersOf({ 'x-forwarded-for': '6.6.6.6', 'cf-connecting-ip': '203.0.113.9' })
    expect(resolveClientIp(h, { trustedHeader: 'cf-connecting-ip' })).toBe('203.0.113.9')
  })

  it('takes the first entry of a comma-separated list', () => {
    const h = headersOf({ 'x-forwarded-for': '1.1.1.1, 10.0.0.1, 10.0.0.2' })
    expect(resolveClientIp(h, { trustedHeader: 'x-forwarded-for' })).toBe('1.1.1.1')
  })

  it('returns unknown when the configured header is absent', () => {
    expect(resolveClientIp(headersOf({}), { trustedHeader: 'cf-connecting-ip' })).toBe('unknown')
  })

  it('reads CLIENT_IP_HEADER from the environment when no override is given', () => {
    const prev = process.env.CLIENT_IP_HEADER
    try {
      process.env.CLIENT_IP_HEADER = 'cf-connecting-ip'
      const h = headersOf({ 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '9.9.9.9' })
      expect(resolveClientIp(h)).toBe('198.51.100.7')
    } finally {
      if (prev === undefined) delete process.env.CLIENT_IP_HEADER
      else process.env.CLIENT_IP_HEADER = prev
    }
  })
})
