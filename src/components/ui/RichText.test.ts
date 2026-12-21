import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { RichText, type LexRoot } from './RichText'

/** Rich-text links typed in the admin keep the page language (STAGE_RU_5B). */
const doc = (url: string): LexRoot => ({
  root: {
    children: [
      {
        type: 'paragraph',
        children: [{ type: 'link', fields: { url }, children: [{ type: 'text', text: 'x' }] }],
      },
    ],
  },
})
const href = (url: string, locale: 'uk' | 'ru') =>
  renderToStaticMarkup(createElement(RichText, { content: doc(url), locale })).match(
    /href="([^"]*)"/,
  )?.[1]

describe('RichText links', () => {
  it('ru: internal → /ru, already /ru and external unchanged', () => {
    expect(href('/delivery', 'ru')).toBe('/ru/delivery')
    expect(href('/ru/delivery', 'ru')).toBe('/ru/delivery')
    expect(href('https://prom.ua/x', 'ru')).toBe('https://prom.ua/x')
    expect(href('mailto:a@b.c', 'ru')).toBe('mailto:a@b.c')
  })
  it('uk: unchanged', () => {
    expect(href('/delivery', 'uk')).toBe('/delivery')
  })
})
