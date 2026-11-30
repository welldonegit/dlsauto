/**
 * Prom description cleanup (§14.3). Descriptions are HTML with inline styles and
 * a boilerplate footer ("Наші переваги / Наши преимущества …", contact-us line).
 * We strip tags and inline styles, keep the meaningful lines, and drop the
 * template footer and the "contact us before ordering" sentence. The result is
 * lexical richText for the product `description` (uk + ru handled separately).
 */
import { decodeEntities } from './xlsx'

/** Earliest of these markers starts the boilerplate footer — cut from there. */
const CUT_MARKERS = [
  'наші переваги',
  'наши преимущества',
  'гарантія на наші',
  'гарантия на наши',
  'відправка по всій украї',
  'отправка по всей украи',
  'самовивіз зі складу',
  'самовывоз со склада',
  'можлива установка',
  'возможна установка',
]

/** Lines that are pure boilerplate anywhere in the text. */
const DROP_LINE = [
  /перед\s+(замов|зака)/i,
  /зв[`'’ʼ]?яж/i,
  /связ?ж[иі]те?сь/i,
  /свяжитесь/i,
  /уточнен(ня|ия)\s+(наяв|налич)/i,
]

/** HTML → trimmed, de-boilerplated lines of plain text. */
export function cleanDescriptionLines(html: string): string[] {
  if (!html) return []
  let s = decodeEntities(html)
  // Block boundaries → newlines; drop every remaining tag and inline style.
  s = s
    .replace(/<\s*(br|\/p|\/li|\/h[1-6]|\/div|\/tr|\/ul|\/ol)\s*[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
  s = decodeEntities(s) // entities exposed after tag removal
  const lines = s
    .split(/\n+/)
    .map((l) => l.replace(/ /g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  // Cut the boilerplate footer at its earliest marker.
  let cut = lines.length
  for (let i = 0; i < lines.length; i++) {
    const low = lines[i].toLowerCase()
    if (CUT_MARKERS.some((m) => low.includes(m))) {
      cut = i
      break
    }
  }
  const kept = lines.slice(0, cut)
  return kept.filter((l) => !DROP_LINE.some((re) => re.test(l)))
}

/** Lexical richText from plain lines (one paragraph per line). */
export function linesToRichText(lines: string[]): RichText | undefined {
  if (!lines.length) return undefined
  return {
    root: {
      type: 'root',
      format: '',
      indent: 0,
      version: 1,
      direction: 'ltr',
      children: lines.map((text) => ({
        type: 'paragraph',
        format: '',
        indent: 0,
        version: 1,
        direction: 'ltr',
        children: [
          { type: 'text', detail: 0, format: 0, mode: 'normal', style: '', text, version: 1 },
        ],
      })),
    },
  }
}

type RichText = {
  root: {
    type: 'root'
    format: ''
    indent: 0
    version: 1
    direction: 'ltr'
    children: {
      type: 'paragraph'
      format: ''
      indent: 0
      version: 1
      direction: 'ltr'
      children: {
        type: 'text'
        detail: 0
        format: 0
        mode: 'normal'
        style: ''
        text: string
        version: 1
      }[]
    }[]
  }
}

/** Single-line plain text (for short fields). */
export function cleanPlain(html: string): string {
  return cleanDescriptionLines(html).join(' ').trim()
}
