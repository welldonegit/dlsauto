import { Fragment, type ReactNode } from 'react'

import type { Locale } from '@/i18n/config'
import { localizeHref } from '@/lib/locale-href'

/**
 * Lexical rich-text renderer with the site's tokenised typography (STAGE_3A §2):
 * headings, paragraphs, lists, links, inline marks. Used for the long legal
 * pages (Оферта, Політика). Body size is responsive (14 / 16 / 18) via the
 * wrapping container; headings and lists carry their own token styles.
 *
 * Node typing is intentionally loose — Payload types the richText tree as
 * `{ type: string; [k]: unknown }` children.
 */

type LexNode = { type: string; [key: string]: unknown }
export type LexRoot = { root: { children?: LexNode[]; [key: string]: unknown } } | null | undefined

// Lexical inline format bitmask.
const IS_BOLD = 1
const IS_ITALIC = 1 << 1
const IS_UNDERLINE = 1 << 3
const IS_CODE = 1 << 4

function text(node: LexNode, key: string): ReactNode {
  const content = String(node.text ?? '')
  const format = typeof node.format === 'number' ? node.format : 0
  let el: ReactNode = content
  if (format & IS_CODE)
    el = (
      <code key={key} style={{ fontFamily: 'var(--font-mono)', fontSize: '0.9em' }}>
        {el}
      </code>
    )
  if (format & IS_BOLD) el = <strong style={{ fontWeight: 600 }}>{el}</strong>
  if (format & IS_ITALIC) el = <em>{el}</em>
  if (format & IS_UNDERLINE) el = <u>{el}</u>
  return <Fragment key={key}>{el}</Fragment>
}

function children(node: LexNode, locale: Locale): ReactNode {
  const kids = (node.children as LexNode[] | undefined) ?? []
  return kids.map((kid, i) => renderInline(kid, String(i), locale))
}

function renderInline(node: LexNode, key: string, locale: Locale): ReactNode {
  switch (node.type) {
    case 'text':
      return text(node, key)
    case 'linebreak':
      return <br key={key} />
    case 'link': {
      const fields = (node.fields as { url?: string; newTab?: boolean } | undefined) ?? {}
      // An internal address typed in the admin keeps the page language (STAGE_RU_5B).
      const url = localizeHref((node.url as string | undefined) ?? fields.url ?? '#', locale)
      const newTab = fields.newTab
      return (
        <a
          key={key}
          href={url}
          target={newTab ? '_blank' : undefined}
          rel={newTab ? 'noopener noreferrer' : undefined}
          className="underline underline-offset-2 [text-decoration-color:var(--color-neutral-400)] hover:[text-decoration-color:var(--color-primary)]"
          style={{ color: 'var(--color-primary)' }}
        >
          {children(node, locale)}
        </a>
      )
    }
    default:
      return <Fragment key={key}>{children(node, locale)}</Fragment>
  }
}

// Custom list markers: the <ul>/<ol> is display:flex (for the gap), which hides
// native markers, so each item draws its own — a red circle for bullets, a red
// number for ordered lists. The marker sits in a fixed column, text flows beside.
const bulletMarker = (
  <span
    aria-hidden="true"
    style={{
      flexShrink: 0,
      width: '0.375rem',
      height: '0.375rem',
      marginTop: '0.56em',
      borderRadius: 'var(--radius-full)',
      backgroundColor: 'var(--color-primary)',
    }}
  />
)

function listItems(node: LexNode, ordered: boolean, locale: Locale): ReactNode {
  const kids = (node.children as LexNode[] | undefined) ?? []
  const start = typeof node.start === 'number' ? (node.start as number) : 1
  return kids.map((li, i) => (
    <li key={i} className="flex" style={{ gap: 'var(--space-12)' }}>
      {ordered ? (
        <span
          aria-hidden="true"
          style={{
            flexShrink: 0,
            minWidth: '1.25rem',
            color: 'var(--color-primary)',
            fontWeight: 500,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {start + i}.
        </span>
      ) : (
        bulletMarker
      )}
      <span className="min-w-0">{children(li, locale)}</span>
    </li>
  ))
}

/**
 * H2 inside long text — the Оферта / Політика heading (24 → 28 at 1024). Also the
 * vacancy description headings (STAGE_VACANCIES, owner 08.12: the in-text H2 is
 * the one exception to the section-H2 scale, PROJECT_CONTEXT §2).
 */
export function ProseHeading({ children }: { children: ReactNode }) {
  return (
    <h2
      className="text-24 font-semibold lg:text-28"
      style={{ margin: 0, letterSpacing: '-0.02em', textWrap: 'balance' }}
    >
      {children}
    </h2>
  )
}

/** Render one block-level node. */
export function renderBlock(node: LexNode, key: string, locale: Locale): ReactNode {
  switch (node.type) {
    case 'heading': {
      const tag = (node.tag as string) || 'h2'
      const base = { margin: 0 }
      if (tag === 'h3')
        return (
          <h3
            key={key}
            className="text-18 font-semibold lg:text-20"
            style={{ ...base, letterSpacing: '-0.01em' }}
          >
            {children(node, locale)}
          </h3>
        )
      return <ProseHeading key={key}>{children(node, locale)}</ProseHeading>
    }
    case 'list': {
      const ordered = (node.listType as string) === 'number' || (node.tag as string) === 'ol'
      const Tag = ordered ? 'ol' : 'ul'
      return (
        <Tag
          key={key}
          className="flex flex-col"
          style={{ margin: 0, paddingLeft: 'var(--space-4)', gap: 'var(--space-8)' }}
        >
          {listItems(node, ordered, locale)}
        </Tag>
      )
    }
    case 'quote':
      return (
        <blockquote
          key={key}
          style={{
            margin: 0,
            paddingLeft: 'var(--space-16)',
            borderLeft: 'var(--border-thick) solid var(--color-neutral-300)',
            color: 'var(--color-neutral-600)',
          }}
        >
          {children(node, locale)}
        </blockquote>
      )
    case 'paragraph':
    default:
      return (
        <p key={key} style={{ margin: 0, textWrap: 'pretty' }}>
          {children(node, locale)}
        </p>
      )
  }
}

/** Render a flat list of Lexical block nodes with a token column gap. */
export function RichTextNodes({ nodes, locale }: { nodes: LexNode[]; locale: Locale }) {
  return (
    <div className="flex flex-col" style={{ gap: 'var(--space-16)' }}>
      {nodes.map((n, i) => renderBlock(n, String(i), locale))}
    </div>
  )
}

/** Render a whole Lexical document. */
export function RichText({ content, locale }: { content: LexRoot; locale: Locale }) {
  const nodes = content?.root?.children ?? []
  return <RichTextNodes nodes={nodes} locale={locale} />
}

/**
 * Split a Lexical document into sections at each H2, for a table of contents.
 * Content before the first H2 becomes an untitled intro section (no ToC entry).
 */
export type LexSection = { id: string; title: string | null; nodes: LexNode[] }

export function splitLexicalSections(content: LexRoot): LexSection[] {
  const nodes = content?.root?.children ?? []
  const sections: LexSection[] = []
  let current: LexSection | null = null
  for (const node of nodes) {
    const isH2 = node.type === 'heading' && ((node.tag as string) || 'h2') === 'h2'
    if (isH2) {
      const title = plainText(node)
      current = { id: `sec-${sections.length + 1}`, title, nodes: [node] }
      sections.push(current)
    } else if (current) {
      current.nodes.push(node)
    } else {
      current = { id: 'sec-intro', title: null, nodes: [node] }
      sections.push(current)
    }
  }
  return sections
}

function plainText(node: LexNode): string {
  if (node.type === 'text') return String(node.text ?? '')
  const kids = (node.children as LexNode[] | undefined) ?? []
  return kids.map(plainText).join('')
}
