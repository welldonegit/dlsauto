/**
 * XML helpers of the Prom (YML) and Google Merchant (RSS) feeds (STAGE_FEEDS_2).
 * Plain string building — the feeds are flat and a writer library is not worth
 * a dependency.
 */

/**
 * Characters XML 1.0 does not allow at all (control chars except tab, LF, CR;
 * lone surrogates; U+FFFE/U+FFFF). Prom: «Стандарт XML/YML не допускає
 * недрукованих спеціальних символів».
 */
const INVALID_XML =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/** Drop characters that are not allowed anywhere in an XML document. */
export function stripInvalidXml(s: string): string {
  return s.replace(INVALID_XML, '')
}

/** Escape text / attribute content: the five predefined entities (Prom help lists all five). */
export function xmlEscape(value: string | number): string {
  return stripInvalidXml(String(value))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** `<![CDATA[…]]>` — a `]]>` inside the text is split across two sections. */
export function cdata(s: string): string {
  return `<![CDATA[${stripInvalidXml(s).replace(/]]>/g, ']]]]><![CDATA[>')}]]>`
}

/** `<tag attrs>escaped</tag>`; nothing when the value is empty. */
export function el(tag: string, value: string | number | null | undefined, attrs = ''): string {
  if (value == null || String(value).trim() === '') return ''
  return `<${tag}${attrs}>${xmlEscape(value)}</${tag}>`
}

/** Collapse runs of whitespace into one space and trim (Prom: «кілька пробілів поспіль»). */
export function collapseSpaces(s: string | null | undefined): string {
  return (s ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * Cut to at most `max` characters at a word boundary (no ellipsis — a product
 * name). A single word longer than `max` is hard-cut. Trailing punctuation left
 * by the cut is dropped.
 */
export function cutByWord(s: string, max: number): string {
  const text = collapseSpaces(s)
  if (text.length <= max) return text
  const head = text.slice(0, max + 1)
  const space = head.lastIndexOf(' ')
  const cut = space > 0 ? head.slice(0, space) : text.slice(0, max)
  return cut.replace(/[\s,;:/–—-]+$/, '')
}
