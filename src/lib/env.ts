/** Build identifier (git sha), injected at build time; "dev" when running locally. */
export function getBuildSha(): string {
  return process.env.NEXT_PUBLIC_BUILD_SHA || process.env.BUILD_SHA || 'dev'
}

/**
 * Origin of THIS environment's site, derived from DOMAIN (always the root
 * domain) and SITE_ENV: stage (`SITE_ENV=staging`) is served on
 * `stage.<DOMAIN>` (Traefik rule in stage.compose.yml), every other value on
 * `<DOMAIN>` — `production` and the closed pre-launch prod (`prelaunch`) alike. The one source for every absolute link: metadataBase, canonical,
 * hreflang, sitemap, JSON-LD, feeds and the KeyCRM files, orders sent to KeyCRM,
 * emails, MonoPay redirect/webhook.
 */
export function getSiteUrl(): string {
  const domain = process.env.DOMAIN
  if (domain)
    return process.env.SITE_ENV === 'staging' ? `https://stage.${domain}` : `https://${domain}`
  return process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'
}

/**
 * Is this a public PRODUCTION deployment? The single switch (Stage 8a §2) that
 * decides whether search engines may index the site at all. Exactly one env var,
 * `SITE_ENV`: only the literal `production` opens indexing. Every other value
 * (stage, the pre-launch prod `prelaunch`, local dev, unset) is treated as
 * non-production and the whole site is closed — robots.txt `Disallow: /` plus an `X-Robots-Tag: noindex` header
 * (middleware). The Docker image is built once and reused for stage and prod, so
 * this must be read at RUNTIME (compose env), never baked at build — hence
 * robots.ts is `force-dynamic` and the middleware reads it per request.
 * Defaulting to closed is the safe failure mode: a forgotten var never exposes a
 * staging site to the index.
 */
export function isProductionSite(): boolean {
  return process.env.SITE_ENV === 'production'
}
