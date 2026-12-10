import { describe, expect, it } from 'vitest'

import { deliveryFieldErrors } from './checkout-delivery'

const picked = { city: 'Дніпро', cityRef: 'c1', branch: 'Відділення №1', branchRef: 'w1' }

describe('deliveryFieldErrors (required delivery point, owner 10.12)', () => {
  it('pickup is not checked', () => {
    expect(deliveryFieldErrors({ type: 'pickup' })).toEqual([])
  })

  it('NP branch / locker and Delivery warehouse picked from the list pass', () => {
    expect(deliveryFieldErrors({ type: 'np', kind: 'branch', ...picked })).toEqual([])
    expect(deliveryFieldErrors({ type: 'np', kind: 'locker', ...picked })).toEqual([])
    expect(deliveryFieldErrors({ type: 'delivery', ...picked })).toEqual([])
  })

  it('typed but not picked point (no ref) is not a choice', () => {
    for (const d of [
      { type: 'np' as const, kind: 'branch' as const },
      { type: 'np' as const, kind: 'locker' as const },
      { type: 'delivery' as const },
    ]) {
      expect(deliveryFieldErrors({ ...d, ...picked, branchRef: undefined })).toEqual(['branch'])
      expect(deliveryFieldErrors({ ...d, ...picked, branchRef: '  ' })).toEqual(['branch'])
    }
  })

  it('empty point is flagged', () => {
    expect(
      deliveryFieldErrors({ type: 'np', ...picked, branch: '', branchRef: undefined }),
    ).toEqual(['branch'])
  })

  it('city typed but not picked flags the city too', () => {
    expect(
      deliveryFieldErrors({ type: 'delivery', city: 'Дніпро', branch: 'x', branchRef: undefined }),
    ).toEqual(['city', 'branch'])
  })

  it('no kind on NP means a branch (ref required)', () => {
    expect(deliveryFieldErrors({ type: 'np', ...picked, branchRef: undefined })).toEqual(['branch'])
  })

  it('door: city and address text are required, refs are not', () => {
    expect(
      deliveryFieldErrors({ type: 'np', kind: 'door', city: 'Київ', branch: 'вул. Січова, 1' }),
    ).toEqual([])
    expect(deliveryFieldErrors({ type: 'np', kind: 'door', city: 'Київ', branch: ' ' })).toEqual([
      'branch',
    ])
    expect(deliveryFieldErrors({ type: 'np', kind: 'door', branch: 'вул. Січова, 1' })).toEqual([
      'city',
    ])
  })
})
