/** Build identifier (git sha), injected at build time; "dev" when running locally. */
export function getBuildSha(): string {
  return process.env.NEXT_PUBLIC_BUILD_SHA || process.env.BUILD_SHA || 'dev'
}

/**
 * Canonical site origin, derived from the single DOMAIN variable.
 * Used for metadataBase, canonical, hreflang and sitemap.
 */
export function getSiteUrl(): string {
  const domain = process.env.DOMAIN
  if (domain) return `https://${domain}`
  return process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'
}

/**
 * Is this a public PRODUCTION deployment? The single switch (Stage 8a §2) that
 * decides whether search engines may index the site at all. Exactly one env var,
 * `SITE_ENV`: only the literal `production` opens indexing. Every other value
 * (stage, local dev, unset) is treated as non-production and the whole site is
 * closed — robots.txt `Disallow: /` plus an `X-Robots-Tag: noindex` header
 * (middleware). The Docker image is built once and reused for stage and prod, so
 * this must be read at RUNTIME (compose env), never baked at build — hence
 * robots.ts is `force-dynamic` and the middleware reads it per request.
 * Defaulting to closed is the safe failure mode: a forgotten var never exposes a
 * staging site to the index.
 */
export function isProductionSite(): boolean {
  return process.env.SITE_ENV === 'production'
}
