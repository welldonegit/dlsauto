'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ProductCard, type ProductCardData } from '@/components/ProductCard'
import type { Locale } from '@/i18n/config'
import { trackViewItemList } from '@/lib/analytics'
import type { VehicleTab } from '@/lib/homeVehicleTabs'
import { useSelectedCar } from '@/lib/selectedCar'

/**
 * Shared "Запчастини на пікапи / позашляховики" section (DLSPickups / DLSSuvs).
 * A 9/16 autoplay video banner on the left (title, subtitle, "Усі …" CTA) and,
 * on the right, a rail of model tabs (brand logo + name + count) over a
 * full-bleed snap-carousel of that model's ProductCards. Switching models
 * cross-fades the row; prev/next arrows disable at the edges. The aside aligns
 * with the content column; the carousel bleeds into the right gutter.
 *
 * Only the tab shown on load arrives with its cards (home weight A6); another
 * tab's cards are fetched from /api/home/vehicle-cards when it is pointed at,
 * focused or picked. The switch is the same cross-fade: the row fades out and
 * fades back in with the new cards — if they are still loading, the row simply
 * stays faded (the previous cards keep its height) until they arrive.
 */

export type VehicleModelTab = VehicleTab

export function VehicleCarousel({
  title,
  subtitle,
  allHref,
  allLabel,
  videoSrc,
  videoLabel,
  models,
  ariaLabel,
  titleId,
  source,
}: {
  title: string
  subtitle: string
  allHref: string
  allLabel: string
  videoSrc: string | null
  videoLabel: string
  models: VehicleModelTab[]
  ariaLabel: string
  titleId: string
  /** Where the other tabs' cards come from (the block's body type, limit, locale). */
  source: { body: 'pickup' | 'suv'; limit: number; locale: Locale }
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const tabsRef = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  const [fading, setFading] = useState(false)
  const [atStart, setAtStart] = useState(true)
  const [atEnd, setAtEnd] = useState(false)
  const [tabsOverflow, setTabsOverflow] = useState(false)
  const fadeT = useRef<ReturnType<typeof setTimeout>>(undefined)
  const car = useSelectedCar()

  // If the visitor's car matches one of the model tabs, select it automatically
  // (render-phase derived-state reset on car change — no effect needed).
  const [prevCar, setPrevCar] = useState(car)
  if (car !== prevCar) {
    setPrevCar(car)
    if (car) {
      const idx = models.findIndex((m) => m.key === car.slug)
      if (idx >= 0) setActive(idx)
    }
  }

  const current = models[active] ?? models[0]

  // Loaded cards per tab key: the initial tab from props, the rest on demand.
  const [loaded, setLoaded] = useState<Record<string, ProductCardData[]>>(() => {
    const init: Record<string, ProductCardData[]> = {}
    for (const m of models) if (m.cards) init[m.key] = m.cards
    return init
  })
  const inflight = useRef(new Map<string, Promise<void>>())
  const [failed, setFailed] = useState<string | null>(null)
  const load = useCallback(
    (key: string) => {
      if (loaded[key] || inflight.current.has(key)) return
      const qs = new URLSearchParams({
        body: source.body,
        model: key,
        limit: String(source.limit),
        locale: source.locale,
      })
      const p = fetch(`/api/home/vehicle-cards?${qs}`, { cache: 'no-store' })
        .then((r) => {
          if (!r.ok) throw new Error(`vehicle-cards ${r.status}`)
          return r.json() as Promise<{ cards: ProductCardData[] | null }>
        })
        .then((d) => setLoaded((o) => ({ ...o, [key]: d.cards ?? [] })))
        .catch(() => setFailed(key))
        .finally(() => inflight.current.delete(key))
      inflight.current.set(key, p)
    },
    [loaded, source.body, source.limit, source.locale],
  )

  // The row shows the active tab's cards once they are loaded; until then it
  // keeps the previous tab's cards (same height, no page jump) faded out.
  const [rowKey, setRowKey] = useState(current?.key ?? '')
  if (current && loaded[current.key] && rowKey !== current.key) setRowKey(current.key)
  const rowCards = useMemo(() => loaded[rowKey] ?? [], [loaded, rowKey])
  const waiting = !!current && rowKey !== current.key
  // The active tab could not be loaded (network) — go back to the tab on screen.
  if (failed) {
    setFailed(null)
    const back = models.findIndex((m) => m.key === rowKey)
    if (current && failed === current.key && back >= 0) setActive(back)
  }

  // A tab chosen by the selected car — fetch it.
  useEffect(() => {
    if (current && !loaded[current.key]) load(current.key)
  }, [current, loaded, load])

  const syncEdges = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    setAtStart(el.scrollLeft <= 2)
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2)
  }, [])

  const syncTabsOverflow = useCallback(() => {
    const el = tabsRef.current
    if (el) setTabsOverflow(el.scrollWidth > el.clientWidth + 2)
  }, [])

  useEffect(() => {
    syncEdges()
    syncTabsOverflow()
    const onResize = () => {
      syncEdges()
      syncTabsOverflow()
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [syncEdges, syncTabsOverflow])

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollLeft = 0
    syncEdges()
  }, [rowKey, syncEdges])

  useEffect(() => () => clearTimeout(fadeT.current), [])

  // GA4 impression for the first model's rail — once per mount (DEV_CONTEXT §8).
  const listFired = useRef(false)
  useEffect(() => {
    if (listFired.current) return
    listFired.current = true
    trackViewItemList(titleId, title, rowCards)
  }, [titleId, title, rowCards])

  // Lazy-load the banner video: don't fetch it (it is ~multi-MB and below the
  // fold) until it nears the viewport; then play, and pause when it leaves.
  const [videoOn, setVideoOn] = useState(false)
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    if (!('IntersectionObserver' in window)) {
      const id = requestAnimationFrame(() => setVideoOn(true))
      return () => cancelAnimationFrame(id)
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setVideoOn(true)
          void v.play().catch(() => {})
        } else v.pause()
      },
      // preload a little before the banner scrolls in (px — IO root margin)
      { rootMargin: `${300}px` },
    )
    io.observe(v)
    return () => io.disconnect()
  }, [])

  const select = (i: number) => {
    if (i === active || fading) return
    if (models[i]) load(models[i].key)
    setFading(true)
    clearTimeout(fadeT.current)
    fadeT.current = setTimeout(() => {
      setActive(i)
      setFading(false)
    }, 200)
  }
  const scrollBy = (dir: number) =>
    scrollRef.current?.scrollBy({ left: dir * (224 + 24), behavior: 'smooth' })

  const side = 'var(--dls-bleed)'

  if (!current) return null

  return (
    <section
      aria-labelledby={titleId}
      className="dls-bleed bg-neutral-50 pb-[var(--space-64)] [--dls-pad:var(--space-16)] md:[--dls-pad:var(--space-32)] lg:pb-[var(--space-96)]"
    >
      <div
        className="grid grid-cols-1 items-stretch gap-[var(--space-24)] md:grid-cols-[17rem_minmax(0,1fr)] wide:grid-cols-[20.5rem_minmax(0,1fr)]"
        style={{ paddingLeft: side }}
      >
        {/* video banner aside */}
        <aside
          className="relative min-w-0 self-start overflow-hidden mr-[var(--dls-bleed)] md:mr-0"
          style={{
            aspectRatio: '9 / 16',
            borderRadius: 'var(--radius-lg)',
            background: 'var(--color-neutral-800)',
            color: 'var(--color-neutral-0)',
          }}
        >
          {videoSrc ? (
            <video
              ref={videoRef}
              src={videoOn ? videoSrc : undefined}
              aria-label={videoLabel}
              muted
              loop
              autoPlay
              playsInline
              preload="none"
              className="absolute inset-0 block h-full w-full"
              style={{ objectFit: 'cover' }}
            />
          ) : null}
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{ background: 'rgba(18,22,28,0.2)' }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(to bottom, rgba(18,22,28,0.72) 0%, rgba(18,22,28,0.32) 55%, rgba(18,22,28,0) 80%)',
            }}
          />
          <div className="relative flex h-full flex-col items-start p-[var(--space-24)]">
            <h2
              id={titleId}
              className="text-32 md:text-[1.625rem] wide:text-32"
              style={{
                margin: 0,
                lineHeight: 1.1,
                fontWeight: 600,
                letterSpacing: '-0.02em',
                color: 'var(--color-neutral-0)',
                textWrap: 'balance',
              }}
            >
              {title}
            </h2>
            <p
              className="text-16"
              style={{
                margin: 'var(--space-12) 0 0',
                lineHeight: 1.5,
                color: 'var(--color-neutral-0)',
                textWrap: 'pretty',
              }}
            >
              {subtitle}
            </p>
            <a
              href={allHref}
              className="dls-fill mt-[var(--space-24)] flex h-[var(--control-h-48)] items-center whitespace-nowrap text-16 no-underline"
              style={{
                boxSizing: 'border-box',
                padding: '0 var(--space-24)',
                borderRadius: 'var(--radius-sm)',
                fontWeight: 600,
                backgroundColor: 'var(--color-primary)',
                color: 'var(--color-neutral-0)',
                ['--dls-fill' as string]: 'var(--color-primary-dark-2)',
              }}
            >
              {allLabel}
            </a>
          </div>
        </aside>

        {/* right: model tabs + carousel + arrows */}
        <div className="flex min-w-0 flex-col">
          <div className="flex min-w-0 flex-col gap-[var(--space-16)]">
            {tabsOverflow ? (
              <div
                aria-hidden="true"
                className="flex items-center gap-[var(--space-8)] text-14"
                style={{ color: 'var(--color-neutral-600)' }}
              >
                <SwipeHand />
                <span>Гортайте</span>
              </div>
            ) : null}
            <div
              ref={tabsRef}
              role="tablist"
              aria-label={ariaLabel}
              className="flex min-w-0 gap-[var(--space-8)] overflow-x-auto"
              style={{ paddingRight: side, scrollbarWidth: 'none' }}
            >
              {models.map((mo, i) => {
                const on = i === active
                return (
                  <button
                    key={mo.key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => select(i)}
                    onPointerEnter={() => load(mo.key)}
                    onFocus={() => load(mo.key)}
                    className="flex h-[var(--control-h-40)] shrink-0 cursor-pointer items-center gap-[var(--space-8)] whitespace-nowrap rounded-[var(--radius-sm)] border-[length:var(--border-hairline)] border-solid pr-[var(--space-16)] pl-[var(--space-12)] text-14 transition-colors duration-200 ease-[var(--ease-brand)]"
                    style={{
                      boxSizing: 'border-box',
                      fontWeight: 500,
                      background: on ? 'var(--color-neutral-900)' : 'var(--color-neutral-0)',
                      color: on ? 'var(--color-neutral-0)' : 'var(--color-neutral-900)',
                      borderColor: on ? 'var(--color-neutral-900)' : 'var(--color-neutral-200)',
                    }}
                  >
                    <span className="flex items-center gap-[0.375rem]">
                      {mo.logo ? (
                        // eslint-disable-next-line @next/next/no-img-element -- small brand mark
                        <img
                          src={mo.logo}
                          alt=""
                          className="block shrink-0"
                          style={{
                            width: 'var(--icon-16)',
                            height: 'var(--icon-16)',
                            objectFit: 'contain',
                            filter: on ? 'brightness(0) invert(1)' : 'none',
                            transition: 'filter var(--duration-200) var(--ease-brand)',
                          }}
                        />
                      ) : null}
                      {mo.label}
                    </span>
                    <span
                      className="text-12"
                      style={{
                        fontWeight: 400,
                        color: on ? 'var(--color-neutral-300)' : 'var(--color-neutral-500)',
                      }}
                    >
                      {mo.count}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div
            ref={scrollRef}
            onScroll={syncEdges}
            className="flex items-stretch gap-[var(--space-24)] overflow-x-auto"
            style={{
              flex: 1,
              margin: '0 0 -9rem calc(var(--space-16) * -1)',
              padding: `var(--space-24) ${side} 10.5rem var(--space-16)`,
              scrollPaddingLeft: 'var(--space-16)',
              scrollSnapType: 'x mandatory',
              scrollbarWidth: 'none',
              opacity: fading || waiting ? 0 : 1,
              transition: 'opacity var(--duration-200) ease-out',
            }}
          >
            {rowCards.map((c) => (
              <div
                key={c.id}
                className="relative flex min-w-0 hover:z-[3]"
                style={{
                  flex: '0 0 14rem',
                  width: '14rem',
                  zIndex: c.discountPercent || c.featured ? 2 : 1,
                  scrollSnapAlign: 'start',
                }}
              >
                <ProductCard data={c} listId={titleId} listName={title} />
              </div>
            ))}
          </div>

          <div
            className="relative hidden justify-end gap-[var(--space-8)] md:flex"
            style={{ zIndex: 2, paddingRight: side }}
          >
            <CarouselArrow dir="prev" disabled={atStart} onClick={() => scrollBy(-1)} />
            <CarouselArrow dir="next" disabled={atEnd} onClick={() => scrollBy(1)} />
          </div>
        </div>
      </div>
    </section>
  )
}

function CarouselArrow({
  dir,
  disabled,
  onClick,
}: {
  dir: 'prev' | 'next'
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === 'prev' ? 'Попередні' : 'Наступні'}
      className="flex shrink-0 items-center justify-center rounded-full border-[length:var(--border-hairline)] border-solid border-neutral-300 transition-colors duration-150 ease-out hover:enabled:border-[color:var(--color-neutral-900)]"
      style={{
        width: 'var(--control-h-48)',
        height: 'var(--control-h-48)',
        background: 'var(--color-neutral-0)',
        color: disabled ? 'var(--color-neutral-400)' : 'var(--color-neutral-900)',
        cursor: disabled ? 'default' : 'pointer',
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        aria-hidden="true"
        style={{
          width: 'var(--icon-20)',
          height: 'var(--icon-20)',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }}
      >
        <path d={dir === 'prev' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} />
      </svg>
    </button>
  )
}

function SwipeHand() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      style={{
        width: 'var(--icon-20)',
        height: 'var(--icon-20)',
        flexShrink: 0,
        fill: 'none',
        stroke: 'var(--color-neutral-900)',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        animation: 'dls-swipe 1.6s ease-in-out infinite',
      }}
    >
      <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2" />
      <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2" />
      <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8" />
      <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
    </svg>
  )
}
