import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'

import { FormatTags } from './FormatTags'

export type VacancyCardLabels = {
  experience: string
  salary: string
  more: string
  moreAria: string
}

/**
 * Vacancy card on «Вакансії» (export: direction badge, title, format tags,
 * experience / salary, outline «Детальніше»). The site's white card; hover —
 * the system hover shadow.
 */
export function VacancyCard({
  title,
  direction,
  format,
  experience,
  salary,
  href,
  labels,
}: {
  title: string
  direction?: string | null
  format?: string | null
  experience?: string | null
  salary?: string | null
  href: string
  labels: VacancyCardLabels
}) {
  return (
    <article
      className="flex min-w-0 flex-col transition-shadow duration-200 hover:shadow-md px-[var(--space-16)] py-[var(--space-24)] md:p-[var(--space-32)]"
      style={{
        boxSizing: 'border-box',
        background: 'var(--color-neutral-white)',
        border: 'var(--border-hairline) solid var(--color-neutral-200)',
        borderRadius: 'var(--radius-lg)',
      }}
    >
      {direction ? (
        <span className="self-start">
          <Badge variant="soft">{direction}</Badge>
        </span>
      ) : null}
      <h3
        className="text-24 font-semibold"
        style={{ margin: 'var(--space-16) 0 0', letterSpacing: '-0.02em' }}
      >
        {title}
      </h3>
      <div style={{ marginTop: 'var(--space-16)' }}>
        <FormatTags format={format} />
      </div>
      <dl
        className="grid grid-cols-2"
        style={{
          margin: 'var(--space-24) 0 var(--space-32)',
          padding: 'var(--space-16) 0 0',
          gap: 'var(--space-16)',
          borderTop: 'var(--border-hairline) solid var(--color-neutral-200)',
        }}
      >
        {[
          [labels.experience, experience],
          [labels.salary, salary],
        ]
          .filter(([, dd]) => dd)
          .map(([dt, dd]) => (
            <div key={dt} className="min-w-0">
              <dt className="text-14" style={{ color: 'var(--color-neutral-500)' }}>
                {dt}
              </dt>
              <dd className="text-16 font-semibold" style={{ margin: 'var(--space-4) 0 0' }}>
                {dd}
              </dd>
            </div>
          ))}
      </dl>
      <div className="mt-auto">
        <Button variant="secondary" size="md" fullWidth href={href} aria-label={labels.moreAria}>
          {labels.more}
        </Button>
      </div>
    </article>
  )
}
