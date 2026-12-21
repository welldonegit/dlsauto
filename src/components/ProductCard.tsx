'use client'

import { useRef, useState } from 'react'

import { useDictionary } from '@/i18n/useLocale'
import { LIST_NAME } from '@/lib/analytics-lists'
import { trackAddToWishlist, trackSelectItem } from '@/lib/analytics'
import { addProductToCart } from '@/lib/cartAdd'
import { thumbOfCard } from '@/lib/media-url'
import { productImageSrc } from '@/lib/product-image'
import { openQuickView } from '@/lib/quickView'
import { discountPercent, isOnSale } from '@/lib/rules/discount'
import { isNew } from '@/lib/rules/isNew'
import { useWishlisted } from '@/lib/wishlist'
import { toggleWishlist } from '@/lib/wishlistToggle'
import type { Product } from '@/payload-types'

import { SeasonSticker, useStickerSeason } from './season/SeasonSticker'

/**
 * ProductCard — the keystone card (DLSProductCard export). Fixed 1/1 photo with
 * a hover-revealed carousel (arrows + dots), wishlist heart and quick-view eye;
 * below it the fit/donor pill, name, OEM, stock line and price, then a cart
 * control. On hover the card lifts, a white backing card grows in behind it and
 * a "Характеристики" panel reveals underneath.
 *
 * States (all from data): in_stock · discount (−N% badge, struck price, red
 * price) · featured (running conic frame) · new («Нове») · popular · sold (dimmed, "Продано",
 * "Знайти схожу"). The donor pill never turns into «Підходить на ваше авто»
 * (owner 07.12).
 *
 * Behaviours per stage 3b: heart → localStorage wishlist (header badge); cart →
 * toast "Кошик — етап 5" (cart is stage 5); quick-view → opens the QuickView
 * modal (or an `onQuickView` override). Links are real §8 URLs (pages in 3c).
 */

/* Styles live in globals.css («product card», .dls-pc*): the card renders on
   every listing, so its repeated values are one rule each, not inline on each
   card (home weight A6, 07.12). State comes in as data-* attributes. */

export type ProductCardData = {
  id: string
  href: string
  name: string
  /** Real OEM number (first), or null when the part has none — then show the SKU. */
  oem: string | null
  /** Article (SKU) — shown as «Артикул: …» when there is no OEM (CATALOG_PLAN §4). */
  sku: string
  price: number
  /** «Стара ціна» (polish 2): above `price` → "−N%" badge, struck old price,
   * red current price; otherwise no discount. */
  oldPrice?: number | null
  /** Donor/model label shown in the pill (e.g. "Ranger 2006–2012"). */
  model: string
  /** Category name — GA4 `item_category` in dataLayer events (polish 2). */
  category?: string | null
  /** All compatible models (own model + alsoFits) for the «Сумісність» line (Р53). */
  compat?: string[]
  brandLogo?: string | null
  status: 'in_stock' | 'sold'
  /** Availability (Р39): in_stock / reserved («Заброньовано») / sold («Продано»).
   * Falls back to `status` when absent. Reserved uses the sold visual (owner 26.11). */
  availability?: 'in_stock' | 'reserved' | 'sold'
  /** Warranty in days (0 = none) — quick-view shows «Гарантія N днів», Р14. */
  warrantyDays?: number
  featured?: boolean
  /** Seasonal sticker flag (product.seasonalDecor); shown only in an active season. */
  seasonalDecor?: boolean
  /** Arrival date + manual pin → «Нове» badge (isNew, DEV_CONTEXT §5). */
  receivedAt?: string | null
  pinnedNew?: boolean
  popular?: boolean
  photos: string[]
  /** Every photo has its 400×400 square at `thumbOfCard(url)` → srcset (STAGE_SPEED_20). */
  thumbs?: boolean
  city: string
  specs: { k: string; v: string }[]
  /** Condition note (product.condition.text) — shown in the quick-view. */
  condition?: string | null
  /** Displayed «Стан» value — used to suppress a condition note that just echoes it. */
  conditionLabel?: string | null
  /** Rich-text description (product.description) — shown in the quick-view «Опис». */
  description?: Product['description']
  /** Whether the manual `description` may be shown (product.showDescription, owner 03.12). */
  showDescription?: boolean | null
  /** Inspection video (mp4) — the extra quick-view gallery slide, if any. */
  video?: string | null
}

/**
 * Shown width of the card photo for the browser's srcset pick (STAGE_SPEED_20,
 * measured on the stand over home / catalog / category / model / product):
 * rails 224 at every width; catalog grids 158–173 below 768, 218–340 at
 * 768–1279, 220–252 from 1280. The largest of each range, so 2× / 3× screens
 * take the 800 variant and 1× desktops the 400 square.
 */
const CARD_PHOTO_SIZES = '(min-width: 1280px) 252px, (min-width: 768px) 340px, 224px'

const groupThousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
const uah = (n: number) => `${groupThousands(n)} ₴`

export function ProductCard({
  data,
  fullCart = false,
  onQuickView,
  listId = 'products',
  listName = LIST_NAME.products,
}: {
  data: ProductCardData
  /** Full-width "В кошик" button instead of the compact icon cart. */
  fullCart?: boolean
  onQuickView?: (data: ProductCardData) => void
  /** GA4 list attribution for select_item (set by the rail that renders the card). */
  listId?: string
  listName?: string
}) {
  const pcd = useDictionary()
  const [hovered, setHovered] = useState(false)
  // Keyboard focus inside the card (:focus-visible) — shows the photo arrows
  // like hover does, so they are visible whenever they can take focus.
  const [kbFocus, setKbFocus] = useState(false)
  const [photo, setPhoto] = useState(0)
  const [pop, setPop] = useState(0)
  // Touch swipe on the photo link: start point, and whether the gesture paged
  // the photo (then the link's click must not open the product).
  const touch = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const fav = useWishlisted(data.id)
  // Seasonal sticker: its own slot at the top-left corner, beside the badge
  // (shifted right by the sticker) and the running frame (DEV_CONTEXT §5).
  const sticker = useStickerSeason(data.seasonalDecor)

  const avail = data.availability ?? (data.status === 'sold' ? 'sold' : 'in_stock')
  const sold = avail === 'sold'
  const reserved = avail === 'reserved'
  const closed = sold || reserved // purchase closed — reserved uses the sold visual (owner 26.11)
  const promo = isOnSale(data.price, data.oldPrice) && !closed
  const oldPrice = promo ? (data.oldPrice as number) : 0
  // «Нове»: receivedAt < 30 days or pinned, only while it can be bought
  // (DEV_CONTEXT §5). Same slot and look as the export's neutral badge.
  const showNew = !promo && !closed && isNew(data, new Date())
  const showPopular = !promo && !closed && !showNew && !!data.popular
  const photos = data.photos.length ? data.photos : ['']
  const hasCarousel = photos.length > 1
  const k = Math.min(photo, photos.length - 1)
  const step = (d: number) => setPhoto((s) => (s + d + photos.length) % photos.length)
  // 400 square / 800 card variant by the shown width (STAGE_SPEED_20); the
  // placeholder and photos without the derived square keep the single src.
  const srcSet = (src: string, isPlaceholder: boolean): string | undefined => {
    const thumb = !isPlaceholder && data.thumbs ? thumbOfCard(src) : null
    return thumb ? `${thumb} 400w, ${src} 800w` : undefined
  }

  const toggleFav = () => {
    const nowFav = toggleWishlist(data)
    if (nowFav) {
      setPop((p) => p + 1)
      trackAddToWishlist(data)
    }
  }
  const selectItem = () => trackSelectItem(listId, listName, data)
  const addToCart = () => addProductToCart(data)

  const hov = hovered
  // Arrows: on hover or keyboard focus in the card. Hidden ones are also
  // visibility:hidden — out of the tab order (owner 06.12, batch 4: invisible
  // arrows took keyboard focus).
  const arrowsShown = hov || kbFocus

  return (
    <article
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={(e) => setKbFocus(e.target.matches(':focus-visible'))}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setKbFocus(false)
      }}
      data-hov={hov || undefined}
      data-decor={sticker ? '' : undefined}
      className="dls-pc relative box-border flex h-full w-full min-w-0 font-sans"
    >
      {/* backing card (grows in on hover, extends down over the specs panel) */}
      <div aria-hidden="true" className="dls-pc__back" />

      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* photo */}
        {/* square photo everywhere (owner 02.12); object-fit:cover crops, no distortion */}
        <div className="dls-pc__photo relative overflow-hidden">
          {/* Photo or placeholder — one decision shared with every image slot. */}
          {(() => {
            const img = productImageSrc(photos[k])
            const alt = img.isPlaceholder
              ? pcd.product.photoMissingAlt
              : pcd.gallery.cardPhoto
                  .replace('{name}', data.name.toLowerCase())
                  .replace('{i}', String(k + 1))
                  .replace('{n}', String(photos.length))
            return (
              // eslint-disable-next-line @next/next/no-img-element -- product photo carousel frame
              <img
                src={img.src}
                srcSet={srcSet(img.src, img.isPlaceholder)}
                sizes={srcSet(img.src, img.isPlaceholder) ? CARD_PHOTO_SIZES : undefined}
                alt={alt}
                loading="lazy"
                decoding="async"
                data-dim={closed || undefined}
                className="dls-pc__img absolute inset-0 block h-full w-full"
              />
            )
          })()}
          {data.featured && !closed ? <RunningFrame /> : null}

          {promo ? (
            <span className="dls-pc__badge dls-pc__badge--promo">
              −{discountPercent(data.price, data.oldPrice)}%
            </span>
          ) : closed ? (
            <span className="dls-pc__badge dls-pc__badge--closed">
              {sold ? pcd.product.sold : pcd.product.reserved}
            </span>
          ) : showNew ? (
            <span className="dls-pc__badge">{pcd.card.new}</span>
          ) : showPopular ? (
            <span className="dls-pc__badge">{pcd.card.popular}</span>
          ) : null}

          {/* Photo → product page, like the title (owner 06.12). A sibling overlay,
              not a wrapper: the heart / quick-view / arrows sit above it and are
              never nested in the link. Out of the tab order and hidden from AT —
              the title link is the one keyboard / screen-reader stop. A horizontal
              swipe pages the photo instead of opening the product. */}
          <a
            href={data.href}
            tabIndex={-1}
            aria-hidden="true"
            className="absolute inset-0 block"
            onClick={(e) => {
              if (swiped.current) {
                e.preventDefault()
                swiped.current = false
                return
              }
              selectItem()
            }}
            onTouchStart={(e) => {
              const t = e.touches[0]
              touch.current = { x: t.clientX, y: t.clientY }
              swiped.current = false
            }}
            onTouchEnd={(e) => {
              const start = touch.current
              touch.current = null
              const t = e.changedTouches[0]
              if (!start || !t || !hasCarousel) return
              const dx = t.clientX - start.x
              const dy = t.clientY - start.y
              if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
                swiped.current = true
                step(dx < 0 ? 1 : -1)
              }
            }}
          />

          {/* top-right actions */}
          <div className="dls-pc__actions absolute flex flex-col">
            <RoundButton
              label={fav ? pcd.card.favRemove : pcd.card.favAdd}
              onClick={toggleFav}
              ariaPressed={fav}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                aria-hidden="true"
                data-on={fav || undefined}
                className="dls-pc__i18 dls-pc__heart"
                style={
                  pop && fav
                    ? {
                        animation: `dls-heart-pop-${pop % 2 ? 'a' : 'b'} var(--duration-300) var(--ease-brand)`,
                      }
                    : undefined
                }
              >
                <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
              </svg>
            </RoundButton>
            <RoundButton
              label={pcd.card.quickView}
              onClick={() => (onQuickView ? onQuickView(data) : openQuickView(data))}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                aria-hidden="true"
                className="dls-pc__i18"
              >
                <path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            </RoundButton>
          </div>

          {/* carousel (hover) */}
          {hasCarousel ? (
            <div data-on={arrowsShown || undefined} className="dls-pc__nav">
              <CarouselArrow side="left" onClick={() => step(-1)} />
              <CarouselArrow side="right" onClick={() => step(1)} />
              <div className="dls-pc__dots absolute flex justify-center">
                {photos.map((_, j) => (
                  <span key={j} data-on={j === k || undefined} className="dls-pc__dot" />
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* donor pill — always «модель роки» with the brand logo; the «Підходить
            на ваше авто» variant is removed (owner 07.12) */}
        {data.model ? (
          <Pill title={data.model}>
            {data.brandLogo ? (
              // eslint-disable-next-line @next/next/no-img-element -- small brand mark
              <img src={data.brandLogo} alt="" className="dls-pc__logo block shrink-0" />
            ) : (
              <span
                aria-hidden="true"
                className="dls-pc__nologo box-border shrink-0 rounded-full"
              />
            )}
            <PillText>{data.model}</PillText>
          </Pill>
        ) : null}

        {/* name: the class sets font-size (--text-16) with its own 1.375rem line */}
        <h3
          title={data.name}
          className="dls-pc__name overflow-hidden text-ellipsis whitespace-nowrap"
        >
          <a href={data.href} onClick={selectItem}>
            {data.name}
          </a>
        </h3>
        <p className="dls-pc__meta overflow-hidden text-ellipsis whitespace-nowrap text-13">
          {data.oem ? `OEM ${data.oem}` : pcd.card.articleSku.replace('{sku}', data.sku)}
        </p>
        {!closed ? (
          <p className="dls-pc__stock flex items-center whitespace-nowrap text-13">
            <span aria-hidden="true" className="dls-pc__pulse" />
            <span>{pcd.product.inStockCity.replace('{city}', data.city)}</span>
          </p>
        ) : null}

        {/* price + cart */}
        <div className="dls-pc__buy flex items-end">
          <div className="min-w-0 flex-1">
            {promo ? <p className="dls-pc__old text-13">{uah(oldPrice)}</p> : null}
            {!closed ? (
              <p data-promo={promo || undefined} className="dls-pc__price whitespace-nowrap">
                {uah(data.price)}
              </p>
            ) : (
              <p className="dls-pc__gone">{pcd.card.gone}</p>
            )}
          </div>
          {!fullCart && !closed ? (
            <button
              type="button"
              onClick={addToCart}
              aria-label={pcd.card.addToCart}
              className="dls-pc__cart flex shrink-0 cursor-pointer items-center justify-center border-0"
            >
              <CartGlyph />
            </button>
          ) : null}
        </div>

        {fullCart && !closed ? (
          <button
            type="button"
            onClick={addToCart}
            aria-label={pcd.card.addToCart}
            className="dls-fill dls-pc__cta mt-[var(--space-12)] flex h-[var(--control-h-48)] w-full cursor-pointer items-center justify-center border-0 font-sans text-16"
          >
            <span>{pcd.card.toCart}</span>
          </button>
        ) : null}

        {closed ? (
          <a
            href={data.href}
            aria-label={pcd.card.findSimilarNamed.replace('{name}', data.name)}
            className="dls-fill dls-pc__similar mt-[var(--space-12)] flex h-[var(--control-h-48)] w-full items-center justify-center whitespace-nowrap text-16 no-underline"
          >
            {pcd.card.findSimilar}
          </a>
        ) : null}

        {/* specs panel (revealed under the card on hover) */}
        <div className="dls-pc__specs">
          <p className="dls-pc__specs-h text-14">{pcd.card.specs}</p>
          {data.compat?.length ? (
            <p className="dls-pc__compat text-13">
              <span>{pcd.card.compat} </span>
              {data.compat.slice(0, 3).join(', ')}
              {data.compat.length > 3
                ? pcd.card.more.replace('{n}', String(data.compat.length - 3))
                : ''}
            </p>
          ) : null}
          <dl className="dls-pc__dl flex flex-col">
            {data.specs.slice(0, 4).map((sp, i) => (
              <div key={i} className="dls-pc__row flex justify-between text-13">
                <dt className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">
                  {sp.k}
                </dt>
                <dd className="overflow-hidden text-ellipsis whitespace-nowrap text-right">
                  {sp.v}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      {sticker ? <SeasonSticker season={sticker} on="card" /> : null}
    </article>
  )
}

function RunningFrame() {
  return <span aria-hidden="true" className="dls-pc__frame" />
}

/** Resting glyph: neutral-900; a pressed (favourite) one: primary — .dls-pc__round. */
function RoundButton({
  label,
  onClick,
  ariaPressed,
  children,
}: {
  label: string
  onClick: () => void
  ariaPressed?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={ariaPressed}
      className="dls-round-fill dls-pc__round flex cursor-pointer items-center justify-center border-0"
    >
      {children}
    </button>
  )
}

/** Photo arrow; slides in when the parent .dls-pc__nav is shown (data-on). */
function CarouselArrow({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  const pcd = useDictionary()
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === 'left' ? pcd.gallery.prevPhoto : pcd.gallery.nextPhoto}
      className={`dls-pc__arrow dls-pc__arrow--${side === 'left' ? 'l' : 'r'} absolute flex cursor-pointer items-center justify-center border-0`}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="dls-pc__i20">
        <path d={side === 'left' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} />
      </svg>
    </button>
  )
}

function CartGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="dls-pc__i20">
      <circle cx="8" cy="21" r="1" />
      <circle cx="19" cy="21" r="1" />
      <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
    </svg>
  )
}

function Pill({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <span title={title} className="dls-pc__pill box-border flex max-w-full items-center self-start">
      {children}
    </span>
  )
}

function PillText({ children }: { children: React.ReactNode }) {
  return (
    <span className="dls-pc__pilltext min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-13">
      {children}
    </span>
  )
}
