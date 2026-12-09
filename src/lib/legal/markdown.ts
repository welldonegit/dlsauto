/**
 * Legal-page markdown → Payload Lexical (STAGE_LEGAL_TEXTS). The four text pages
 * (Оферта, Політика, Доставка та оплата, Гарантія та повернення) live as .md in
 * docs/content/legal/ and are written into the single `richText` block of their
 * page — the same template LegalPage renders.
 *
 * Only the subset the texts use is understood: `# ` (page title, not part of the
 * body), `## ` / `### ` headings, paragraphs, `- ` bullet lists, `1. ` numbered
 * lists, `**bold**`. Anything else (tables, quotes, nested lists, markdown links,
 * `*italic*`, code) throws — the block can't show it, so the owner is asked
 * rather than the text silently changed.
 *
 * `links` turns an exact phrase into a link wherever it appears in the body text
 * (e.g. the page names inside the Оферта); the phrase itself stays unchanged.
 */

export type LexNode = { type: string; [key: string]: unknown }
export type LexDoc = { root: LexNode & { children: LexNode[] } }

export type ParsedLegal = {
  /** The `# ` line. */
  title: string
  /** The body (everything after the `# ` line) as a Lexical document. */
  content: LexDoc
  /** Plain text of the first paragraph — the page's meta-description source. */
  intro: string
}

export type LegalLinks = Record<string, string>

const IS_BOLD = 1

const textNode = (text: string, format = 0): LexNode => ({
  type: 'text',
  detail: 0,
  format,
  mode: 'normal',
  style: '',
  text,
  version: 1,
})

const element = (type: string, children: LexNode[], extra: Record<string, unknown> = {}) => ({
  type,
  format: '',
  indent: 0,
  version: 1,
  direction: 'ltr',
  ...extra,
  children,
})

const linkNode = (url: string, children: LexNode[]): LexNode =>
  element('link', children, {
    version: 3,
    fields: { linkType: 'custom', url, newTab: false },
  })

/** Split one text run into text + link nodes by the `links` phrases. */
function withLinks(text: string, format: number, links: LegalLinks): LexNode[] {
  const phrases = Object.keys(links).filter((p) => p && text.includes(p))
  if (!phrases.length) return [textNode(text, format)]
  // Earliest match first; on a tie, the longer phrase.
  let at = -1
  let phrase = ''
  for (const p of phrases) {
    const i = text.indexOf(p)
    if (at === -1 || i < at || (i === at && p.length > phrase.length)) {
      at = i
      phrase = p
    }
  }
  const out: LexNode[] = []
  if (at > 0) out.push(textNode(text.slice(0, at), format))
  out.push(linkNode(links[phrase], [textNode(phrase, format)]))
  const rest = text.slice(at + phrase.length)
  if (rest) out.push(...withLinks(rest, format, links))
  return out
}

/** Inline markdown: `**bold**` only. */
function inline(src: string, links: LegalLinks, line: number): LexNode[] {
  if (/(^|[^*])\*(?!\*)|\[[^\]]*\]\(|`/.test(src.replace(/\*\*[^*]+\*\*/g, ''))) {
    throw new Error(`legal md, line ${line}: unsupported inline markup: ${src}`)
  }
  const out: LexNode[] = []
  const re = /\*\*([^*]+)\*\*/g
  let last = 0
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index > last) out.push(...withLinks(src.slice(last, m.index), 0, links))
    out.push(...withLinks(m[1], IS_BOLD, links))
    last = m.index + m[0].length
  }
  if (last < src.length) out.push(...withLinks(src.slice(last), 0, links))
  return out
}

function plain(nodes: LexNode[]): string {
  return nodes
    .map((n) => (n.type === 'text' ? String(n.text) : plain((n.children as LexNode[]) ?? [])))
    .join('')
}

const BULLET = /^- (.*)$/
const NUMBERED = /^(\d+)\. (.*)$/
const UNSUPPORTED = /^(>|\s+[-*\d]|\* |\+ |\||```|#{4,} |<)/

export function parseLegalMarkdown(md: string, links: LegalLinks = {}): ParsedLegal {
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  let title: string | null = null
  const children: LexNode[] = []
  let para: string[] = []
  let paraLine = 0
  let list: { ordered: boolean; start: number; items: LexNode[] } | null = null

  const flushPara = () => {
    if (para.length) children.push(element('paragraph', inline(para.join(' '), links, paraLine)))
    para = []
  }
  const flushList = () => {
    if (list) {
      children.push(
        element('list', list.items, {
          listType: list.ordered ? 'number' : 'bullet',
          start: list.start,
          tag: list.ordered ? 'ol' : 'ul',
        }),
      )
    }
    list = null
  }

  lines.forEach((raw, i) => {
    const n = i + 1
    const line = raw.trimEnd()
    if (!line.trim()) {
      flushPara()
      flushList()
      return
    }
    if (UNSUPPORTED.test(line)) {
      throw new Error(`legal md, line ${n}: unsupported markup: ${line}`)
    }
    const heading = /^(#{1,3}) (.+)$/.exec(line)
    if (heading) {
      flushPara()
      flushList()
      const level = heading[1].length
      if (level === 1) {
        if (title !== null || children.length) {
          throw new Error(`legal md, line ${n}: "# " must be the first line and only once`)
        }
        title = heading[2].trim()
        return
      }
      // Headings never become links (the Оферта's «7. Гарантія та повернення»).
      children.push(element('heading', inline(heading[2].trim(), {}, n), { tag: `h${level}` }))
      return
    }
    const bullet = BULLET.exec(line)
    const numbered = bullet ? null : NUMBERED.exec(line)
    if (bullet || numbered) {
      flushPara()
      const ordered = !!numbered
      if (list && list.ordered !== ordered) flushList()
      if (!list) list = { ordered, start: numbered ? Number(numbered[1]) : 1, items: [] }
      const body = bullet ? bullet[1] : numbered![2]
      list.items.push(
        element('listitem', inline(body.trim(), links, n), { value: list.items.length + 1 }),
      )
      return
    }
    if (list) {
      throw new Error(
        `legal md, line ${n}: text right after a list item (continuation lines are not supported)`,
      )
    }
    if (!para.length) paraLine = n
    para.push(line.trim())
  })
  flushPara()
  flushList()

  if (title === null) throw new Error('legal md: no "# " title line')
  const firstPara = children.find((c) => c.type === 'paragraph')
  return {
    title,
    content: { root: element('root', children) },
    intro: firstPara ? plain(firstPara.children as LexNode[]) : '',
  }
}
