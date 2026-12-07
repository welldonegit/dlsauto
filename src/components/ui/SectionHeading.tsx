import type { CSSProperties, ReactNode } from 'react'

/**
 * Heading scale (owner 07.12, PROJECT_CONTEXT §2): one breakpoint for the whole
 * site — 1024 (`lg`). Size, line-height, weight and tracking come only from the
 * type tokens (`--text-*--line-height/--font-weight/--letter-spacing`), never
 * from inline styles at the call site.
 *   hero    — home first-screen H1: 40 → 56
 *   page    — page H1 (catalog, search, favorites, contacts, legal…): 40 → 48
 *   section — section H2: 32 → 40
 * A deliberate departure from the export (which mixes 1024/1280/1360).
 */
export const HEADING_SCALE = {
  hero: 'text-40 lg:text-d',
  page: 'text-40 lg:text-48',
  section: 'text-32 lg:text-40',
} as const

type HeadingProps = {
  children: ReactNode
  id?: string
  /** Layout-only classes (grid placement, flex, margins). Not typography. */
  className?: string
  /** Layout/colour only (margin, color, textWrap, minWidth…). Not typography. */
  style?: CSSProperties
  'aria-label'?: string
}

/**
 * Section heading — the one H2 style on the site (32 → 40 at 1024, semibold).
 * `as="h1"` renders the page-H1 scale (40 → 48). Optional eyebrow (uppercase
 * label) and numbered step H3 ("01 Оберіть марку"); without them the heading
 * element is rendered bare so it can sit directly in the caller's grid/flex.
 * Margin stays 0 from preflight, so a caller's CSS class can still set it.
 */
export function SectionHeading({
  children,
  eyebrow,
  step,
  as: As = 'h2',
  id,
  className,
  style,
  'aria-label': ariaLabel,
}: HeadingProps & {
  eyebrow?: string
  step?: { num: string; title: ReactNode }
  as?: 'h1' | 'h2'
}) {
  const size = As === 'h1' ? HEADING_SCALE.page : HEADING_SCALE.section
  const heading = (
    <As
      id={id}
      aria-label={ariaLabel}
      className={className ? `${size} ${className}` : size}
      style={style}
    >
      {children}
    </As>
  )
  if (!eyebrow && !step) return heading
  return (
    <div className="flex flex-col" style={{ gap: 'var(--space-16)' }}>
      {eyebrow ? (
        <span
          className="font-semibold uppercase"
          style={{
            fontSize: 'var(--text-13)',
            letterSpacing: '0.08em',
            color: 'var(--color-primary)',
          }}
        >
          {eyebrow}
        </span>
      ) : null}
      {heading}
      {step ? <StepHeading num={step.num} title={step.title} /> : null}
    </div>
  )
}

/** Page H1 (40 → 48 at 1024): catalog, search, favorites, contacts, legal, order. */
export function PageHeading(props: HeadingProps) {
  return <SectionHeading {...props} as="h1" />
}

/** Numbered step subheading — "01 Оберіть марку". */
export function StepHeading({ num, title }: { num: string; title: ReactNode }) {
  return (
    <h3
      className="flex items-baseline font-semibold"
      style={{ gap: 'var(--space-12)', fontSize: 'var(--text-20)', margin: 0 }}
    >
      <span style={{ color: 'var(--color-primary)' }}>{num}</span>
      <span style={{ color: 'var(--color-neutral-900)' }}>{title}</span>
    </h3>
  )
}
