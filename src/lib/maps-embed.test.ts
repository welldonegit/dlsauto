import { describe, expect, it } from 'vitest'

import { mapEmbedUrl, parseMapEmbed } from './maps-embed'

const EMBED =
  'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d2678.1!2d35.1!3d47.8!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x0%3A0x0!2z0J_RltCy0LTQtdC90L3QtSDRiNC-0YHQtSwgNjQ!5e0!3m2!1suk!2sua!4v1733580000000!5m2!1suk!2sua'

describe('parseMapEmbed', () => {
  it('keeps an embed address as is', () => {
    expect(parseMapEmbed(EMBED)).toEqual({ ok: true, url: EMBED })
    expect(parseMapEmbed(`  ${EMBED}\n`)).toEqual({ ok: true, url: EMBED })
  })

  it('takes only the src address out of a whole iframe code', () => {
    const code = `<iframe src="${EMBED}" width="600" height="450" style="border:0;" allowfullscreen="" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`
    expect(parseMapEmbed(code)).toEqual({ ok: true, url: EMBED })
    // single quotes and HTML-escaped ampersands in the copied src
    const amp = 'https://www.google.com/maps/embed?pb=!1m1&amp;hl=uk'
    expect(parseMapEmbed(`<IFRAME width='600' src='${amp}'></IFRAME>`)).toEqual({
      ok: true,
      url: 'https://www.google.com/maps/embed?pb=!1m1&hl=uk',
    })
  })

  it('empty → no map', () => {
    expect(parseMapEmbed('')).toEqual({ ok: true, url: null })
    expect(parseMapEmbed('   ')).toEqual({ ok: true, url: null })
    expect(parseMapEmbed(null)).toEqual({ ok: true, url: null })
    expect(parseMapEmbed(undefined)).toEqual({ ok: true, url: null })
  })

  it('refuses other addresses', () => {
    for (const bad of [
      'https://evil.example/maps/embed?pb=x', // other host
      'https://www.google.com.evil.example/maps/embed?pb=x', // look-alike host
      'https://maps.google.com/maps/embed?pb=x', // not the embed host
      'http://www.google.com/maps/embed?pb=x', // not https
      'https://www.google.com/maps/place/Zaporizhzhia', // share link, not embed
      'https://www.google.com/maps/embedder?pb=x', // path look-alike
      'https://maps.app.goo.gl/abc123', // short share link
      'https://user:pw@www.google.com/maps/embed?pb=x', // credentials
      'javascript:alert(1)',
      'не посилання',
      '<iframe src="https://evil.example/maps/embed"></iframe>', // iframe to another host
      '<iframe width="600"></iframe>', // iframe without src
      '<script src="https://www.google.com/maps/embed"></script>', // not an iframe
      42,
    ]) {
      expect(parseMapEmbed(bad)).toEqual({ ok: false, error: 'not_embed' })
    }
  })

  it('mapEmbedUrl: only the keyless /maps/embed form', () => {
    expect(mapEmbedUrl(EMBED)).toBe(EMBED)
    expect(mapEmbedUrl('https://www.google.com/maps/embed/v1/place?q=x')).toBeNull()
  })
})
