import { describe, expect, it } from 'vitest'

import { telegramBlockView } from './telegram-block'

const block = {
  heading: 'DLSAuto у Telegram',
  items: [
    { icon: 'service', title: 'Автосервіс', text: 'Ремонти' },
    { icon: 'parts', title: 'Авторозбірка', text: 'Запчастини' },
  ],
}

describe('telegramBlockView', () => {
  it('shows the block with the settings link', () => {
    const v = telegramBlockView(block, 'https://t.me/dlsauto')
    expect(v?.href).toBe('https://t.me/dlsauto')
    expect(v?.items.map((i) => i.icon)).toEqual(['service', 'parts'])
  })
  it('hides the block when the link is empty or #', () => {
    expect(telegramBlockView(block, '')).toBeNull()
    expect(telegramBlockView(block, null)).toBeNull()
    expect(telegramBlockView(block, undefined)).toBeNull()
    expect(telegramBlockView(block, '#')).toBeNull()
  })
  it('hides an empty block: no heading and no filled item', () => {
    expect(
      telegramBlockView({ heading: ' ', items: [{ icon: 'service' }] }, 'https://t.me/x'),
    ).toBeNull()
    expect(telegramBlockView({}, 'https://t.me/x')).toBeNull()
  })
  it('keeps a block with items but no heading, drops empty items', () => {
    const v = telegramBlockView(
      { items: [{ icon: 'buyout', title: 'Автовикуп' }, { icon: 'parts' }] },
      'https://t.me/x',
    )
    expect(v?.items).toEqual([{ icon: 'buyout', title: 'Автовикуп', text: '' }])
  })
  it('an unknown icon falls back to service', () => {
    const v = telegramBlockView({ items: [{ icon: 'other', title: 'X' }] }, 'https://t.me/x')
    expect(v?.items[0]?.icon).toBe('service')
  })
})
