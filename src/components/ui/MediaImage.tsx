import Image, { getImageProps } from 'next/image'
import type { CSSProperties } from 'react'
import { preload } from 'react-dom'

import { siteMediaUrl } from '@/lib/media-url'
import type { Media } from '@/payload-types'

/**
 * Thin wrapper over next/image for Payload media relations. Accepts the related
 * value as it arrives from the data layer (a Media object when populated, a
 * number or null otherwise) and picks a sharp variant. Renders a neutral
 * placeholder box when the media is missing. Always `fill` — the caller sizes
 * the positioned parent.
 */

type SizeKey = 'thumb' | 'card' | 'gallery' | 'original'

export type MediaLike = number | Media | null | undefined

function pick(media: Media, size: SizeKey): string | null {
  return siteMediaUrl(media, size === 'original' ? [] : [size])
}

export function MediaImage({
  media,
  size = 'card',
  alt,
  sizes,
  priority,
  className,
  style,
}: {
  media: MediaLike
  size?: SizeKey
  /** Override the media's own alt (e.g. decorative → ''). */
  alt?: string
  sizes?: string
  priority?: boolean
  className?: string
  style?: CSSProperties
}) {
  const obj = media && typeof media === 'object' ? media : null
  const src = obj ? pick(obj, size) : null
  if (!src) {
    return (
      <div
        aria-hidden="true"
        className={className}
        style={{ background: 'var(--color-neutral-200)', ...style, position: 'absolute', inset: 0 }}
      />
    )
  }
  return (
    <Image
      src={src}
      alt={alt ?? obj?.alt ?? ''}
      fill
      sizes={sizes ?? '100vw'}
      priority={priority}
      // First-screen photo (hero): its preload and request go first (STAGE_SPEED_20).
      fetchPriority={priority ? 'high' : undefined}
      className={className}
      style={{ objectFit: 'cover', ...style }}
    />
  )
}

/**
 * Art-directed variant of {@link MediaImage}: a second photo for narrow screens
 * (e.g. a vertical one for phones). Without `narrow` it is exactly MediaImage.
 * With it, a `<picture>` whose `<source>` carries the narrow photo for
 * `narrowQuery` and whose `<img>` falls back to `media` — the browser fetches
 * only the one that matches. `priority` preloads both, each `<link>` gated by
 * the same media query, so the preload names the photo actually shown.
 */
export function ArtDirectedMediaImage({
  media,
  narrow,
  narrowQuery,
  size = 'card',
  alt,
  sizes,
  priority,
  className,
  style,
}: {
  media: MediaLike
  /** Photo for viewports matching `narrowQuery`; empty → `media` everywhere. */
  narrow: MediaLike
  /** Media query for the narrow photo, e.g. '(max-width: 767px)'. */
  narrowQuery: string
  size?: SizeKey
  alt?: string
  sizes?: string
  priority?: boolean
  className?: string
  style?: CSSProperties
}) {
  const obj = media && typeof media === 'object' ? media : null
  const narrowObj = narrow && typeof narrow === 'object' ? narrow : null
  const src = obj ? pick(obj, size) : null
  const narrowSrc = narrowObj ? pick(narrowObj, size) : null
  if (!narrowSrc) {
    return (
      <MediaImage
        media={media}
        size={size}
        alt={alt}
        sizes={sizes}
        priority={priority}
        className={className}
        style={style}
      />
    )
  }
  const common = {
    alt: alt ?? obj?.alt ?? narrowObj?.alt ?? '',
    fill: true,
    sizes: sizes ?? '100vw',
    priority, // eager, like MediaImage; the preloads are emitted below, per media query
    fetchPriority: priority ? ('high' as const) : undefined,
    className,
    style: { objectFit: 'cover' as const, ...style },
  }
  const narrowProps = getImageProps({ ...common, src: narrowSrc }).props
  // No wide photo → the narrow one is the only image (the source still gates nothing extra).
  const wideProps = getImageProps({ ...common, src: src ?? narrowSrc }).props
  const wideQuery = `not all and ${narrowQuery}`
  if (priority) {
    preload(narrowProps.src, {
      as: 'image',
      imageSrcSet: narrowProps.srcSet,
      imageSizes: narrowProps.sizes,
      media: narrowQuery,
      fetchPriority: 'high',
    })
    if (src) {
      preload(wideProps.src, {
        as: 'image',
        imageSrcSet: wideProps.srcSet,
        imageSizes: wideProps.sizes,
        media: wideQuery,
        fetchPriority: 'high',
      })
    }
  }
  return (
    <picture>
      <source media={narrowQuery} srcSet={narrowProps.srcSet} sizes={narrowProps.sizes} />
      <img {...wideProps} alt={common.alt} />
    </picture>
  )
}
