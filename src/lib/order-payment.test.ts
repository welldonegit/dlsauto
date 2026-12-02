import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { applyMonopayEvent, ensureInvoiceForOrder } from './order-payment'

// Test group 1 (prompt §Проверка): a repeat click does NOT create a second
// invoice — once the order has an invoiceId/pageUrl, the same link is reused
// and monobank is never called again (STAGE_MONOPAY §1).
describe('ensureInvoiceForOrder — one invoice per order', () => {
  beforeEach(() => vi.stubEnv('MONOPAY_TOKEN', 'test-token'))
  afterEach(() => vi.unstubAllEnvs())

  it('creates once, then reuses the stored link on a repeat submit', async () => {
    const createInvoice = vi.fn(async () => ({ invoiceId: 'inv1', pageUrl: 'https://pay/inv1' }))
    const updates: unknown[] = []
    const payload = {
      update: vi.fn(async (a: unknown) => {
        updates.push(a)
        return {}
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    const common = {
      payload,
      orderId: 1,
      number: 'DLS-100001',
      amount: 500,
      locale: 'uk' as const,
      validityHours: 3,
      paymentBase: { type: 'card', paid: false },
      deps: { createInvoice, now: () => 1_700_000_000_000 },
    }

    // First click — no invoice yet → create one.
    const r1 = await ensureInvoiceForOrder(common)
    expect(r1).toEqual({ status: 'created', pageUrl: 'https://pay/inv1' })
    expect(createInvoice).toHaveBeenCalledTimes(1)
    // The merged payment keeps type/paid and stores the invoice.
    const data = (updates[0] as { data: { payment: Record<string, unknown> } }).data
    expect(data.payment.type).toBe('card')
    expect(data.payment.paid).toBe(false)
    expect(data.payment.monopayInvoiceId).toBe('inv1')
    expect(data.payment.monopayStatus).toBe('created')

    // Repeat submit — the order already has the invoice → reuse, no second create.
    const r2 = await ensureInvoiceForOrder({
      ...common,
      existingInvoiceId: 'inv1',
      existingPageUrl: 'https://pay/inv1',
    })
    expect(r2).toEqual({ status: 'existing', pageUrl: 'https://pay/inv1' })
    expect(createInvoice).toHaveBeenCalledTimes(1) // still exactly one monobank call
  })

  it('skips when no token (checkout behaves as before)', async () => {
    vi.stubEnv('MONOPAY_TOKEN', '')
    const createInvoice = vi.fn()
    const r = await ensureInvoiceForOrder({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      payload: { update: vi.fn() } as any,
      orderId: 1,
      number: 'DLS-100002',
      amount: 500,
      locale: 'uk',
      validityHours: 3,
      paymentBase: { type: 'card', paid: false },
      deps: { createInvoice },
    })
    expect(r).toEqual({ status: 'skipped' })
    expect(createInvoice).not.toHaveBeenCalled()
  })
})

// Test group 2 (prompt §Проверка): a duplicate webhook is ignored and a reordered
// (out-of-order) webhook never overwrites a newer state (STAGE_MONOPAY §2).
describe('applyMonopayEvent — duplicate & out-of-order webhooks', () => {
  const T1 = '2026-12-02T10:00:00.000Z'
  const T2 = '2026-12-02T10:05:00.000Z'
  const T3 = '2026-12-02T10:10:00.000Z'

  it('applies the first success and flags becamePaid', () => {
    const r = applyMonopayEvent(
      { paid: false, monopayModifiedDate: null },
      { status: 'success', modifiedDate: T2 },
    )
    expect(r).toEqual({
      apply: true,
      patch: { paid: true, monopayStatus: 'success', monopayModifiedDate: T2 },
      becamePaid: true,
    })
  })

  it('ignores a duplicate of the same event (same modifiedDate)', () => {
    const r = applyMonopayEvent(
      { paid: true, monopayModifiedDate: T2 },
      { status: 'success', modifiedDate: T2 },
    )
    expect(r).toEqual({ apply: false })
  })

  it('ignores a reordered earlier event arriving after a newer one', () => {
    const r = applyMonopayEvent(
      { paid: true, monopayModifiedDate: T2 },
      { status: 'processing', modifiedDate: T1 },
    )
    expect(r).toEqual({ apply: false })
  })

  it('applies a genuinely later refund after success (reversal wins)', () => {
    const r = applyMonopayEvent(
      { paid: true, monopayModifiedDate: T2 },
      { status: 'reversed', modifiedDate: T3 },
    )
    expect(r).toEqual({
      apply: true,
      patch: { paid: false, monopayStatus: 'reversed', monopayModifiedDate: T3 },
      becamePaid: false,
    })
  })
})
