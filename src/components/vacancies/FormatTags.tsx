import { Badge } from '@/components/ui/Badge'
import { StatusDot } from '@/components/ui/StatusDot'

/** Work-format lines of a vacancy (`format`, one per line) → tags. */
export function formatTags(format: string | null | undefined): string[] {
  return (format ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
}

/** Lines of a description block (`items`, one per line). */
export const itemLines = formatTags

/**
 * Work-format tags («На місці», «Повний день»): the outline Badge with a green
 * StatusDot (STAGE_VACANCIES, owner 08.12).
 */
export function FormatTags({ format }: { format: string | null | undefined }) {
  const tags = formatTags(format)
  if (!tags.length) return null
  return (
    <ul
      className="flex flex-wrap"
      style={{ margin: 0, padding: 0, listStyle: 'none', gap: 'var(--space-8)' }}
    >
      {tags.map((t) => (
        <li key={t}>
          <Badge variant="outline">
            <StatusDot size="sm">{t}</StatusDot>
          </Badge>
        </li>
      ))}
    </ul>
  )
}
