import { describe, expect, it } from 'vitest'

import { evaluateBasicAuth, isBasicAuthExempt } from './basic-auth'

const CREDS = { user: 'stage', password: 's3cret' }
const ok = (u: string, p: string) => `Basic ${btoa(`${u}:${p}`)}`

describe('evaluateBasicAuth', () => {
  it('is disabled (open) when credentials are not configured', () => {
    expect(evaluateBasicAuth({ pathname: '/', authorization: null, user: '', password: '' })).toBe(
      'disabled',
    )
  })

  it('accepts correct credentials', () => {
    expect(
      evaluateBasicAuth({ pathname: '/', authorization: ok('stage', 's3cret'), ...CREDS }),
    ).toBe('ok')
  })

  it('rejects wrong credentials and missing header', () => {
    expect(
      evaluateBasicAuth({ pathname: '/', authorization: ok('stage', 'wrong'), ...CREDS }),
    ).toBe('unauthorized')
    expect(evaluateBasicAuth({ pathname: '/', authorization: null, ...CREDS })).toBe('unauthorized')
  })

  it('exempts health and webhooks even without credentials', () => {
    expect(evaluateBasicAuth({ pathname: '/api/health', authorization: null, ...CREDS })).toBe(
      'exempt',
    )
    expect(
      evaluateBasicAuth({ pathname: '/api/webhooks/monopay', authorization: null, ...CREDS }),
    ).toBe('exempt')
  })

  it('still gates /admin (admin keeps its own login on top)', () => {
    expect(evaluateBasicAuth({ pathname: '/admin', authorization: null, ...CREDS })).toBe(
      'unauthorized',
    )
    expect(
      evaluateBasicAuth({ pathname: '/admin', authorization: ok('stage', 's3cret'), ...CREDS }),
    ).toBe('ok')
  })

  it('handles passwords containing a colon', () => {
    expect(
      evaluateBasicAuth({
        pathname: '/',
        authorization: ok('stage', 'a:b:c'),
        user: 'stage',
        password: 'a:b:c',
      }),
    ).toBe('ok')
  })
})

describe('isBasicAuthExempt', () => {
  it('matches only health, webhooks and the internal revalidate', () => {
    expect(isBasicAuthExempt('/api/health')).toBe(true)
    expect(isBasicAuthExempt('/api/webhooks/monopay')).toBe(true)
    expect(isBasicAuthExempt('/api/webhooks/keycrm/stock/x')).toBe(true)
    expect(isBasicAuthExempt('/api/internal/revalidate')).toBe(true)
    expect(isBasicAuthExempt('/api/internal/other')).toBe(false)
    expect(isBasicAuthExempt('/api/novaposhta')).toBe(false)
    expect(isBasicAuthExempt('/')).toBe(false)
  })
})
