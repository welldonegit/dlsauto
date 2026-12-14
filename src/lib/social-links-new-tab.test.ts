import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * Owner 14.12: every social / messenger link opens in a new tab. Source guard —
 * the components are not rendered in unit tests, so each place that shows such
 * a link is read and every anchor in it must carry target="_blank" + rel.
 */
const read = (f: string) => readFileSync(path.join(process.cwd(), f), 'utf8')

/** The body of a top-level function, up to the next top-level declaration. */
function fnBody(src: string, name: string): string {
  const start = src.indexOf(`function ${name}(`)
  expect(start, `function ${name}`).toBeGreaterThanOrEqual(0)
  const rest = src.slice(start + 1)
  const end = rest.search(/\n(?:export )?(?:async )?function |\nconst [A-Z]/)
  return end < 0 ? rest : rest.slice(0, end)
}

/** Opening tags of `<a` / `<Button` in a piece of JSX. */
const anchors = (jsx: string) => jsx.match(/<(?:a|Button)\s[^>]*>/g) ?? []

describe('social / messenger links open in a new tab (owner 14.12)', () => {
  const cases: [file: string, fn: string, count: number][] = [
    ['src/components/layout/Header.tsx', 'SocialLinks', 2],
    ['src/components/layout/Footer.tsx', 'Socials', 1],
    ['src/components/layout/MegaMenu.tsx', 'MessengerLink', 1],
    ['src/components/blocks/TelegramBlock.tsx', 'TelegramBlock', 1],
  ]
  it.each(cases)('%s → %s', (file, fn, count) => {
    const tags = anchors(fnBody(read(file), fn))
    expect(tags).toHaveLength(count)
    for (const t of tags) {
      expect(t).toContain('target="_blank"')
      expect(t).toContain('rel="noopener"')
    }
  })

  it('«Контакти»: Telegram and Viber channels', () => {
    const src = read('src/app/(frontend)/[locale]/contacts/page.tsx')
    for (const kind of ['telegram', 'viber']) {
      const at = src.indexOf(`kind: '${kind}' as const`)
      expect(at).toBeGreaterThanOrEqual(0)
      expect(src.slice(at, src.indexOf('}', at))).toContain("target: '_blank'")
    }
    // The channel anchor sets rel for a new tab.
    expect(read('src/components/blocks/contacts.tsx')).toContain(
      "rel={channel.target === '_blank' ? 'noopener' : undefined}",
    )
  })
})
