'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Container } from '@/components/ui/layout'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { type ServiceVariant, openServiceDialog } from '@/lib/service-dialog'
import { useDictionary } from '@/i18n/useLocale'

/**
 * «Гарячі пропозиції» (home banner slider, Р55 — DLSAuto-Головна-B export). A
 * horizontal snap-rail of 1040×480 (≈2.17:1) banner cards: one full-width card
 * below 768, two per row from 768 (owner 09.12); 16px radius; prev/next
 * arrows on tablet+desktop. Each card is an uploaded image; until one is set it
 * shows the dark placeholder with the title + subtitle (export demo state). The
 * link is optional — with it the card is a link, without it a static tile. A
 * card with a service dialog (STAGE_SERVICE_DIALOGS) is a button that opens it.
 */
/**
 * Shown banner width (STAGE_SPEED_20): one per row below 768 (container width),
 * two per row from 768 (measured: 328 at 360, 358 at 390, 340 at 768, 596 at
 * 1280, 676 from 1536 — the container's maximum).
 */
const HOT_BANNER_SIZES =
  '(min-width: 1536px) 676px, (min-width: 768px) calc(50vw - 44px), calc(100vw - 32px)'

export type HotOfferCard = {
  src: string | null
  /** 800 / 1600 variants by width (STAGE_SPEED_20); null → `src` only. */
  srcSet?: string | null
  title: string
  subtitle: string
  href: string | null
  /** Service dialog the banner opens; set → the card is a button, `href` is null. */
  dialog: ServiceVariant | null
}

export function HotOffers({ heading, items }: { heading: string; items: HotOfferCard[] }) {
  const dict = useDictionary()
  const railRef = useRef<HTMLDivElement>(null)
  const [atStart, setAtStart] = useState(true)
  const [atEnd, setAtEnd] = useState(false)

  const syncEdges = useCallback(() => {
    const el = railRef.current
    if (!el) return
    setAtStart(el.scrollLeft <= 2)
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2)
  }, [])
  useEffect(() => {
    syncEdges()
    window.addEventListener('resize', syncEdges)
    return () => window.removeEventListener('resize', syncEdges)
  }, [syncEdges])

  const scrollBy = (dir: number) => {
    const el = railRef.current
    const step = el?.firstElementChild
      ? el.firstElementChild.getBoundingClientRect().width + 24
      : 320
    // Honour prefers-reduced-motion: the JS `behavior` option overrides the CSS
    // `scroll-behavior: auto` the global reduced-motion reset sets, so branch here.
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el?.scrollBy({ left: dir * step, behavior: reduce ? 'auto' : 'smooth' })
  }

  if (!items.length) return null

  return (
    <section aria-labelledby="hot-title" className="dls-hot">
      <Container className="dls-hot__head">
        <SectionHeading id="hot-title" className="dls-hot__title">
          {heading}
        </SectionHeading>
        <div className="dls-hot__arrows">
          <HotArrow dir="prev" disabled={atStart} onClick={() => scrollBy(-1)} />
          <HotArrow dir="next" disabled={atEnd} onClick={() => scrollBy(1)} />
        </div>
      </Container>
      <Container>
        <div ref={railRef} onScroll={syncEdges} className="dls-hot__rail">
          {items.map((c, i) => {
            const inner = c.src ? (
              // eslint-disable-next-line @next/next/no-img-element -- banner image (1040×480)
              <img
                src={c.src}
                srcSet={c.srcSet ?? undefined}
                sizes={c.srcSet ? HOT_BANNER_SIZES : undefined}
                alt={c.title}
                loading="lazy"
                decoding="async"
                className="dls-hot__img"
              />
            ) : (
              <span className="dls-hot__ph">
                <span className="dls-hot__phTitle">{c.title}</span>
                {c.subtitle ? <span className="dls-hot__phSub">{c.subtitle}</span> : null}
              </span>
            )
            const label = c.title || dict.blocks.banner
            const dialog = c.dialog
            if (dialog) {
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => openServiceDialog(dialog)}
                  aria-label={label}
                  aria-haspopup="dialog"
                  className="dls-hot__card cursor-pointer text-left"
                >
                  {inner}
                </button>
              )
            }
            return c.href ? (
              <Link key={i} href={c.href} aria-label={label} className="dls-hot__card">
                {inner}
              </Link>
            ) : (
              <div key={i} className="dls-hot__card" role="img" aria-label={label}>
                {inner}
              </div>
            )
          })}
        </div>
      </Container>
    </section>
  )
}

function HotArrow({
  dir,
  disabled,
  onClick,
}: {
  dir: 'prev' | 'next'
  disabled: boolean
  onClick: () => void
}) {
  const dict = useDictionary()
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === 'prev' ? dict.common.prev : dict.common.next}
      className="dls-hot__arrow"
    >
      <svg viewBox="0 0 24 24" aria-hidden>
        <path
          d={dir === 'prev' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
}
