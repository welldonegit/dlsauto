import { describe, expect, it } from 'vitest'

import { publishCheck, type QueuedPhoto } from './lifecycle'

const q = (role: QueuedPhoto['role'], state: QueuedPhoto['state'], mediaId: number | null) => ({
  role,
  state,
  mediaId,
})

describe('publishCheck (26.3 п. 3)', () => {
  it('only a draft', () => {
    expect(publishCheck({ lifecycle: 'awaiting_keycrm', photos: [1], queue: [] }).ok).toBe(false)
    expect(publishCheck({ lifecycle: 'legacy', photos: [1], queue: [] }).ok).toBe(false)
  })
  it('photos still processing → not yet', () => {
    const c = publishCheck({
      lifecycle: 'draft',
      photos: [1],
      queue: [q('main', 'done', 1), q('extra', 'queued', null), q('defect', 'processing', null)],
    })
    expect(c).toEqual({ ok: false, reason: 'Фото ще обробляються (1 з 3).' })
  })
  it('all processed, main good, an extra failed → ok', () => {
    expect(
      publishCheck({
        lifecycle: 'draft',
        photos: [1, 2],
        queue: [q('main', 'done', 1), q('extra', 'done', 2), q('extra', 'error', null)],
      }),
    ).toEqual({ ok: true })
  })
  it('main failed: an imported extra in front is not enough; a hand-added one is', () => {
    const queue = [q('main', 'error', null), q('extra', 'done', 2)]
    expect(publishCheck({ lifecycle: 'draft', photos: [2], queue }).ok).toBe(false)
    expect(publishCheck({ lifecycle: 'draft', photos: [9, 2], queue }).ok).toBe(true)
  })
  it('no photos at all (no card photos, no import queue) → ok, placeholder (owner 17.12)', () => {
    expect(publishCheck({ lifecycle: 'draft', photos: [], queue: [] })).toEqual({ ok: true })
    expect(publishCheck({ lifecycle: 'draft', photos: [5], queue: [] }).ok).toBe(true)
  })
  it('import photos all failed and none in the card → still not ok', () => {
    const queue = [q('main', 'error', null), q('extra', 'error', null)]
    expect(publishCheck({ lifecycle: 'draft', photos: [], queue })).toEqual({
      ok: false,
      reason: 'Немає головного фото — додайте його в картці.',
    })
  })
})
