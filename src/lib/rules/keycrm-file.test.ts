import { describe, expect, it } from 'vitest'

import { FILE_FRESH_MS, fileExportState } from './keycrm-file'

const readAt = new Date('2026-12-17T10:00:00Z')
const t = readAt.getTime()

describe('file «Не пов’язані з KeyCRM»: when it may be downloaded (button = route)', () => {
  it('the latest export within an hour of its reconcile — fresh', () => {
    expect(fileExportState({ id: 7, readAt }, 7, t)).toBe('fresh')
    expect(fileExportState({ id: 7, readAt: readAt.toISOString() }, 7, t + FILE_FRESH_MS)).toBe(
      'fresh',
    )
  })
  it('over an hour after the reconcile — stale (no button)', () => {
    expect(fileExportState({ id: 7, readAt }, 7, t + FILE_FRESH_MS + 1)).toBe('stale')
    expect(fileExportState({ id: 7, readAt }, 7, t + 3 * 24 * 60 * 60_000)).toBe('stale')
  })
  it('not the latest export, or no export at all — superseded (no button)', () => {
    expect(fileExportState({ id: 8, readAt }, 7, t)).toBe('superseded')
    expect(fileExportState(null, 7, t)).toBe('superseded')
    expect(fileExportState({ id: 7, readAt }, null, t)).toBe('superseded')
  })
})
