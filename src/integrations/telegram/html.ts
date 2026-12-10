/**
 * Telegram HTML (parse_mode=HTML) helpers. Everything a customer typed goes
 * through {@link esc}; the message is capped at {@link TELEGRAM_MAX} characters.
 */

/** Bot API limit for one message (characters after entity parsing). */
export const TELEGRAM_MAX = 4096

/** Escape text (and attribute values) for Telegram HTML: & < > ". */
export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** `<a href="…">text</a>` with both parts escaped. */
export function link(href: string, text: string): string {
  return `<a href="${esc(href)}">${esc(text)}</a>`
}

/**
 * Cap the HTML at `max` characters: cut, never inside a tag or an entity, close
 * the tags the cut left open, end with «…». The raw HTML is never shorter than
 * the visible text, so a capped source is within Telegram's limit.
 */
export function fitTelegram(html: string, max = TELEGRAM_MAX): string {
  if (html.length <= max) return html
  const ELLIPSIS = '…'
  // Reserve room for the ellipsis and the closing tags we may need to add.
  let cut = html.slice(0, max - ELLIPSIS.length - '</b></i></a>'.length)
  const lt = cut.lastIndexOf('<')
  if (lt > cut.lastIndexOf('>')) cut = cut.slice(0, lt)
  const amp = cut.lastIndexOf('&')
  if (amp > cut.lastIndexOf(';')) cut = cut.slice(0, amp)
  const open = (tag: string) =>
    (cut.match(new RegExp(`<${tag}[ >]`, 'g'))?.length ?? 0) -
    (cut.match(new RegExp(`</${tag}>`, 'g'))?.length ?? 0)
  let closing = ''
  for (const tag of ['a', 'i', 'b']) if (open(tag) > 0) closing += `</${tag}>`
  return `${cut.trimEnd()}${ELLIPSIS}${closing}`
}
