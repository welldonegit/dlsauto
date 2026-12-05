/**
 * Site-wide HTTP Basic auth for non-production environments (deploy prep §4).
 * A closed stage must not be publicly reachable; a single login/password set via
 * env (BASIC_AUTH_USER / BASIC_AUTH_PASSWORD) gates the whole site in front of
 * everything else — the Payload admin keeps its own login on top.
 *
 * Enabled purely by presence of both env vars: prod leaves them unset, so this
 * is a no-op there. These paths stay open so the deployment keeps working:
 *   - /api/health          — container/uptime monitoring,
 *   - /api/webhooks/*       — inbound callbacks (monoPay, KeyCRM) from external callers
 *                            that cannot send our basic-auth credentials,
 *   - /api/internal/revalidate — worker → web cache drop (own token, stage 6),
 *   - GET/HEAD of image sources: /api/media/file/* (Payload uploads) and the
 *     static pictures in public/ (/images/*, /logos/*). The Next image
 *     optimizer (/_next/image) fetches its source with an internal request that
 *     carries no headers (`fetchInternalImage` → `headers: {}`), so behind basic
 *     auth every optimized picture failed with «internal image response failed
 *     … 401» (caught on the first stage deploy 05.12). /_next/image itself, the
 *     pages, /admin, the rest of /api and /feeds stay behind the password.
 *
 * Pure and env-injectable so it unit-tests without a request object; the
 * middleware builds the 401 response from the decision.
 */

export type BasicAuthDecision =
  | 'disabled' // not configured → site is open
  | 'exempt' // always-open path (health, webhooks, internal revalidate, image sources)
  | 'ok' // valid credentials
  | 'unauthorized' // missing/wrong credentials → challenge

/**
 * Image sources the optimizer reads internally. Prefixes, not exact files:
 * uploads are dynamic; public/images and public/logos hold only pictures.
 */
const IMAGE_SOURCE_PREFIXES = ['/api/media/file/', '/images/', '/logos/'] as const

function isImageSource(pathname: string, method: string): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false
  // No dot-segments: never let a prefix match vouch for another path.
  if (pathname.includes('..')) return false
  return IMAGE_SOURCE_PREFIXES.some(
    (prefix) => pathname.startsWith(prefix) && pathname.length > prefix.length,
  )
}

/** The single list of paths that skip basic auth. `method` defaults to GET. */
export function isBasicAuthExempt(pathname: string, method = 'GET'): boolean {
  return (
    pathname === '/api/health' ||
    pathname.startsWith('/api/webhooks/') ||
    pathname === '/api/internal/revalidate' ||
    isImageSource(pathname, method.toUpperCase())
  )
}

/** Decode a `Basic base64(user:pass)` Authorization header. */
function parseBasic(header: string | null): { user: string; password: string } | null {
  if (!header) return null
  const [scheme, encoded] = header.split(' ')
  if (scheme?.toLowerCase() !== 'basic' || !encoded) return null
  let decoded: string
  try {
    decoded = atob(encoded)
  } catch {
    return null
  }
  const sep = decoded.indexOf(':')
  if (sep < 0) return null
  // Password may itself contain ':'; split only on the first.
  return { user: decoded.slice(0, sep), password: decoded.slice(sep + 1) }
}

export function evaluateBasicAuth(input: {
  pathname: string
  authorization: string | null
  /** HTTP method; image sources are open for GET/HEAD only. Defaults to GET. */
  method?: string
  user?: string
  password?: string
}): BasicAuthDecision {
  const user = input.user ?? process.env.BASIC_AUTH_USER
  const password = input.password ?? process.env.BASIC_AUTH_PASSWORD
  if (!user || !password) return 'disabled'

  if (isBasicAuthExempt(input.pathname, input.method)) return 'exempt'

  const creds = parseBasic(input.authorization)
  if (creds && creds.user === user && creds.password === password) return 'ok'
  return 'unauthorized'
}
