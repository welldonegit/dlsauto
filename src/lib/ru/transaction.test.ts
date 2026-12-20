import { describe, expect, it, vi } from 'vitest'

import { assertTransactionOpen } from './transaction'

describe('assertTransactionOpen', () => {
  it('passes while the transaction of the req is the one begun', () => {
    expect(() => assertTransactionOpen({ transactionID: 'tx1' }, 'tx1')).not.toThrow()
  })

  it('after an error inside the transaction the next write does not run', async () => {
    const req: { transactionID?: string } = { transactionID: 'tx1' }
    const writes: string[] = []
    // Payload on an error: rolls back and drops the id from req (killTransaction).
    const failingUpdate = vi.fn(async () => {
      delete req.transactionID
      writes.push('update (rolled back by Payload)')
    })
    const nextWrite = vi.fn(async () => {
      writes.push('next write')
    })
    const flow = async () => {
      await failingUpdate()
      assertTransactionOpen(req, 'tx1')
      await nextWrite()
    }
    await expect(flow()).rejects.toThrow('the transaction was closed by Payload')
    expect(nextWrite).not.toHaveBeenCalled()
    expect(writes).toEqual(['update (rolled back by Payload)'])
  })

  it('another transaction on the req is not this one', () => {
    expect(() => assertTransactionOpen({ transactionID: 'tx2' }, 'tx1')).toThrow()
  })
})
