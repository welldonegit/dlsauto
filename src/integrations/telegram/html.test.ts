import { describe, expect, it } from 'vitest'

import { TELEGRAM_MAX, esc, fitTelegram, link } from './html'

describe('esc', () => {
  it('escapes & < > " — customer input never becomes markup', () => {
    expect(esc('<b>Ivan</b> & "Co"')).toBe('&lt;b&gt;Ivan&lt;/b&gt; &amp; &quot;Co&quot;')
    expect(esc(undefined)).toBe('')
  })
  it('link escapes both the address and the text', () => {
    expect(link('https://x.ua/?a=1&b="2"', '<i>')).toBe(
      '<a href="https://x.ua/?a=1&amp;b=&quot;2&quot;">&lt;i&gt;</a>',
    )
  })
})

describe('fitTelegram', () => {
  it('leaves a short message as is', () => {
    expect(fitTelegram('<b>Hi</b>')).toBe('<b>Hi</b>')
  })
  it('caps at 4096 and ends with «…»', () => {
    const out = fitTelegram(`<b>Title</b>\n${'а'.repeat(10_000)}`)
    expect(out.length).toBeLessThanOrEqual(TELEGRAM_MAX)
    expect(out.endsWith('…')).toBe(true)
    expect(out.startsWith('<b>Title</b>')).toBe(true)
  })
  it('never cuts inside an entity or a tag, closes the open tag', () => {
    const body = `<b>${'&amp;'.repeat(2000)}</b>`
    const out = fitTelegram(body, 100)
    expect(out.length).toBeLessThanOrEqual(100)
    expect(out).toMatch(/(&amp;)+…<\/b>$/)
    const withLink = fitTelegram(`x <a href="https://e.ua">${'y'.repeat(200)}</a>`, 60)
    expect(withLink).toMatch(/^x <a href="https:\/\/e\.ua">y+…<\/a>$/)
    const insideTag = fitTelegram(`${'z'.repeat(40)}<a href="https://very-long.example">t</a>`, 60)
    expect(insideTag).toBe(`${'z'.repeat(40)}…`)
  })
})
