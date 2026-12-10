import { describe, expect, it, vi } from 'vitest'

import { enqueueTelegram } from './outbox'

const ON = { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: 'c' } as unknown as NodeJS.ProcessEnv
const OFF = {} as unknown as NodeJS.ProcessEnv

describe('enqueueTelegram', () => {
  it('queues one pending row keyed by the event', async () => {
    const create = vi.fn(async () => ({}))
    const now = new Date('2026-12-10T10:00:00Z')
    expect(
      await enqueueTelegram({ create }, { kind: 'order', refId: 4, text: 'hi' }, { now, env: ON }),
    ).toBe('queued')
    expect(create).toHaveBeenCalledWith({
      collection: 'telegram-messages',
      data: {
        key: 'order:4',
        kind: 'order',
        refId: '4',
        text: 'hi',
        status: 'pending',
        attempts: 0,
        nextAttemptAt: now.toISOString(),
      },
    })
  })
  it('off → nothing queued', async () => {
    const create = vi.fn(async () => ({}))
    expect(
      await enqueueTelegram({ create }, { kind: 'lead', refId: 1, text: 'x' }, { env: OFF }),
    ).toBe('disabled')
    expect(create).not.toHaveBeenCalled()
  })
  it('a failed insert never throws and logs no message text', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const create = vi.fn(async () => {
      throw new Error('duplicate key')
    })
    expect(
      await enqueueTelegram(
        { create },
        { kind: 'review', refId: 9, text: '+380671234567' },
        { env: ON },
      ),
    ).toBe('failed')
    expect(err).toHaveBeenCalledWith('[telegram] review 9: queueing failed')
    err.mockRestore()
  })
})
