import { jsonLdHtml } from '@/lib/seo/jsonld'

/**
 * Renders a schema.org JSON-LD block (Stage 8b §3). One place for the
 * `<script type="application/ld+json">` tag so pages pass a plain object. The
 * payload is serialized with `jsonLdHtml` (escapes `<`, so review text cannot
 * close the tag); `dangerouslySetInnerHTML` is the intended Next pattern here.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(data) }} />
  )
}
