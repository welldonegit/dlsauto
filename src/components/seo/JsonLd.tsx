/**
 * Renders a schema.org JSON-LD block (Stage 8b §3). One place for the
 * `<script type="application/ld+json">` tag so pages pass a plain object. The
 * payload is our own serialized data (no user HTML), so `dangerouslySetInnerHTML`
 * is the intended Next pattern here.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
  )
}
