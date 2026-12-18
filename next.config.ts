import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'

// Single source of truth for the public domain (see .env.example → DOMAIN).
// Used here for CSP; and in the app for metadataBase / canonical / hreflang / sitemap.
const domain = process.env.DOMAIN || 'localhost'
const isProd = process.env.NODE_ENV === 'production'

// CSP is Report-Only in stage 0; enforcement and tightening happen in stage 10
// (owner 18.12: 'unsafe-eval' and Report-Only are decided in session 3).
// Third parties (polish 2): GTM + GTM preview, GA4 without ad features, Meta
// pixel — per Google's «Use Tag Manager with a CSP» guide; Meta documents no CSP
// list, so its hosts are those of the pixel base code (connect.facebook.net
// script, www.facebook.com/tr hits). Any other vendor added in GTM needs its
// hosts here first.
const GTM = 'https://www.googletagmanager.com'
const GTM_PREVIEW = 'https://tagmanager.google.com'
const GA = 'https://*.google-analytics.com'
const META_SCRIPT = 'https://connect.facebook.net'
const META = 'https://www.facebook.com'
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "img-src 'self' data: blob: https:",
  `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${GTM} ${GTM_PREVIEW} ${META_SCRIPT}`,
  `style-src 'self' 'unsafe-inline' ${GTM} ${GTM_PREVIEW} https://fonts.googleapis.com`,
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src 'self' https://${domain} https://*.${domain} ${GTM} ${GA} https://*.google.com ${META}`,
  // Google Maps embed on «Контакти» (batch 14); GTM's <noscript> iframe.
  `frame-src 'self' https://www.google.com ${GTM}`,
  "frame-ancestors 'self'",
  "form-action 'self'",
].join('; ')

const securityHeaders = [
  { key: 'Content-Security-Policy-Report-Only', value: contentSecurityPolicy },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  // HSTS only in production (behind TLS); never on http localhost.
  ...(isProd
    ? [
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=63072000; includeSubDomains; preload',
        },
      ]
    : []),
]

// Browser cache (STAGE_SPEED_20, owner 09.12; DEV_CONTEXT §2). /_next/static is
// content-hashed and already immutable (Next's own header); HTML is not cached
// (dynamic render). Header rules here win over a route's own Cache-Control, so:
// - API answers (Payload REST, health; most own routes already say no-store) —
//   never cached, except media files: their header depends on the response
//   status and `?v`, and is set by the route `api/media/file/[filename]`;
// - public/ (/logos, /images) changes only with a deploy and has no hash in the
//   name — a day, then revalidated (ETag → 304).
const browserCacheHeaders = [
  {
    source: '/api/:path((?!media/file/).*)',
    headers: [{ key: 'Cache-Control', value: 'no-store' }],
  },
  ...['/logos/:path*', '/images/:path*'].map((source) => ({
    source,
    headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, must-revalidate' }],
  })),
]

const nextConfig: NextConfig = {
  // Standalone output for a small, self-contained Docker runtime image.
  output: 'standalone',
  experimental: {
    // The proxy (middleware) buffers request bodies up to this size; beyond it the
    // body is cut. One lead photo is ≤ 10 MB plus the multipart fields
    // (POST /api/lead-photo, STAGE_FORMS_24B). Server actions keep their 1 MB.
    proxyClientMaxBodySize: '11mb',
  },
  images: {
    // Next 16 allows local next/image sources without a query only. Media files
    // on site pages carry `?v=<updatedAt>` (browser cache, src/lib/media-url.ts);
    // everything else stays query-free, as by default.
    localPatterns: [{ pathname: '/api/media/file/**' }, { pathname: '/**', search: '' }],
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }, ...browserCacheHeaders]
  },
}

export default withPayload(nextConfig)
