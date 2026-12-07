/**
 * Google Maps embed link for a pickup point (`pickup-points.mapEmbedUrl`,
 * batch 14, owner 07.12). The admin pastes either the embed address
 * (`https://www.google.com/maps/embed?pb=…`) or the whole «Вбудувати карту»
 * code (`<iframe src="…" …></iframe>`); only the address is kept. Anything
 * else — another host, another path, plain http, a share link — is refused:
 * the page frames only Google's embed (the CSP allows frames from
 * https://www.google.com and nothing more). Pure, no I/O — used by the field
 * hook/validation and by the «Контакти» page.
 */

export type MapEmbedParse = { ok: true; url: string | null } | { ok: false; error: 'not_embed' }

/** Decode the entities a copied iframe `src` may carry (`&amp;` and friends). */
function decodeAttr(v: string): string {
  return v
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
}

/** The embed address, or null when it is not a Google Maps embed. */
export function mapEmbedUrl(raw: string): string | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (u.protocol !== 'https:') return null
  if (u.hostname !== 'www.google.com') return null
  if (u.username || u.password || u.port) return null
  // the keyless «Вбудувати карту» form only (/maps/embed/v1/… needs an API key)
  if (u.pathname !== '/maps/embed') return null
  return u.href
}

/**
 * Field value → stored value. Empty → `{ ok: true, url: null }`; an embed
 * address or a whole iframe code → the address; anything else → `not_embed`.
 */
export function parseMapEmbed(input: unknown): MapEmbedParse {
  if (input == null) return { ok: true, url: null }
  if (typeof input !== 'string') return { ok: false, error: 'not_embed' }
  const s = input.trim()
  if (!s) return { ok: true, url: null }
  let candidate = s
  if (/^<iframe[\s>]/i.test(s)) {
    const m = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(s)
    const src = m ? (m[1] ?? m[2] ?? m[3] ?? '') : ''
    if (!src) return { ok: false, error: 'not_embed' }
    candidate = decodeAttr(src.trim())
  }
  const url = mapEmbedUrl(candidate)
  return url ? { ok: true, url } : { ok: false, error: 'not_embed' }
}
