'use client'

import { useId, useState } from 'react'

/**
 * Star rating picker (STAGE_FORMS_24B) — the input twin of `Stars`: same glyph,
 * primary fill up to the value, neutral-300 outline beyond. A radio group: five
 * native radios (visually hidden) inside the star labels, so arrows move and
 * select, Tab enters/leaves the group, and each star is announced as «N з 5».
 * Pointer hover lights the stars up to the cursor; a click picks. Size —
 * `--icon-32`; focus ring and the hover lift live in globals.css
 * (`.dls-rate`, transform only, none under prefers-reduced-motion).
 */
const STAR =
  'M11.53 2.3a.53.53 0 0 1 .94 0l2.31 4.68a2.12 2.12 0 0 0 1.6 1.16l5.16.76a.53.53 0 0 1 .3.9l-3.74 3.64a2.12 2.12 0 0 0-.61 1.88l.88 5.14a.53.53 0 0 1-.77.56l-4.62-2.43a2.12 2.12 0 0 0-1.97 0L6.4 21.02a.53.53 0 0 1-.77-.56l.88-5.14a2.12 2.12 0 0 0-.61-1.88L2.16 9.8a.53.53 0 0 1 .3-.9l5.16-.76a2.12 2.12 0 0 0 1.6-1.16z'

export function StarRatingInput({
  label,
  starLabel,
  value,
  onChange,
  required,
  error,
}: {
  /** Group label («Оцінка»). */
  label: string
  /** Per-star accessible name with `{n}` («{n} з 5»). */
  starLabel: string
  value: number
  onChange: (n: number) => void
  required?: boolean
  error?: string
}) {
  const id = useId()
  const [hover, setHover] = useState(0)
  const lit = hover || value
  return (
    <div>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-l`}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-e` : undefined}
        className="dls-rate flex items-center"
        style={{ gap: 'var(--space-12)' }}
        onMouseLeave={() => setHover(0)}
      >
        <span
          id={`${id}-l`}
          style={{ fontSize: 'var(--text-16)', color: 'var(--color-neutral-600)' }}
        >
          {label}
          {required ? '*' : ''}
        </span>
        <span className="flex" style={{ gap: 'var(--space-4)' }}>
          {[1, 2, 3, 4, 5].map((n) => {
            const on = n <= lit
            return (
              <label
                key={n}
                className="dls-rate__star cursor-pointer"
                onMouseEnter={() => setHover(n)}
              >
                <input
                  type="radio"
                  name={id}
                  value={n}
                  checked={value === n}
                  onChange={() => onChange(n)}
                  aria-label={starLabel.replace('{n}', String(n))}
                  className="sr-only"
                />
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  style={{
                    width: 'var(--icon-32)',
                    height: 'var(--icon-32)',
                    display: 'block',
                    fill: on ? 'var(--color-primary)' : 'none',
                    stroke: on ? 'var(--color-primary)' : 'var(--color-neutral-300)',
                    strokeWidth: 1.5,
                    strokeLinejoin: 'round',
                    transition:
                      'fill var(--duration-150) var(--ease-brand), stroke var(--duration-150) var(--ease-brand)',
                  }}
                >
                  <path d={STAR} />
                </svg>
              </label>
            )
          })}
        </span>
      </div>
      {error ? (
        <p
          id={`${id}-e`}
          style={{
            margin: 'var(--space-4) 0 0',
            fontSize: 'var(--text-13)',
            lineHeight: 'var(--text-18)',
            color: 'var(--color-primary)',
          }}
        >
          {error}
        </p>
      ) : null}
    </div>
  )
}
