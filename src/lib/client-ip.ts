/**
 * Resolve the real visitor IP from request headers — safely behind a proxy
 * (deploy prep §3). The site runs behind Cloudflare + Dokploy's Traefik, so the
 * order rate limit (STAGE_MONOPAY §8) and logs must see the visitor, not the
 * proxy — but without spoof-trusting a client-supplied header.
 *
 * `X-Forwarded-For` is a chain each hop *appends* to, so its leftmost entry is
 * whatever the original client sent — a value anyone can forge to dodge the
 * per-IP limit. We therefore trust a forwarded header ONLY when a trusted edge
 * is named via env `CLIENT_IP_HEADER` (set in compose to `cf-connecting-ip`,
 * which Cloudflare always overwrites with the true peer and a client cannot
 * spoof through it). With no `CLIENT_IP_HEADER` configured we trust nothing and
 * return 'unknown' — the safe default: a forgotten/empty config can never let a
 * spoofed header through (it just collapses every caller into one bucket).
 *
 * An operator who terminates at a proxy that sanitises XFF can opt into it
 * explicitly with `CLIENT_IP_HEADER=x-forwarded-for` (first entry is used).
 */

/** Minimal shape satisfied by both `Headers` and Next's `ReadonlyHeaders`. */
export interface HeaderGetter {
  get(name: string): string | null
}

export function resolveClientIp(headers: HeaderGetter, opts?: { trustedHeader?: string }): string {
  const configured = opts?.trustedHeader ?? process.env.CLIENT_IP_HEADER ?? ''
  const headerName = configured.trim().toLowerCase()
  // No trusted proxy configured → do not believe any forwarded header.
  if (!headerName) return 'unknown'

  const raw = headers.get(headerName)
  if (!raw) return 'unknown'

  // The header may carry a comma-separated list (XFF-style); the trusted edge
  // puts the real client first. Take the first non-empty entry.
  const first = raw.split(',')[0]?.trim()
  return first || 'unknown'
}
