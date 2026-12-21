import Link from 'next/link'

import type { ProductCardData } from '@/components/ProductCard'
import { Container } from '@/components/ui/layout'
import { RichText } from '@/components/ui/RichText'
import { carLabel } from '@/lib/auto-description'
import { condTextToShow, hasRichText } from '@/lib/description'
import { hasDerivedThumb, siteMediaUrl } from '@/lib/media-url'
import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { toReco, relatedTypesOf } from '@/lib/reco'
import { displaySpecRows, toProductCardData } from '@/lib/productCard'
import type { SpecValueTable } from '@/lib/spec-values-ru'
import {
  alternatives,
  availability,
  boughtTogether,
  fromSameCar,
  sameCarMode,
  sameCarTitle,
  isBulky,
  modelYears,
} from '@/lib/rules'
import { discountPercent, isOnSale } from '@/lib/rules/discount'
import { formatScheduleLines } from '@/lib/schedule'
import { productImageAlt } from '@/lib/seo/templates'
import type { Brand, Donor, Media, Model, PartType, Product } from '@/payload-types'

import { ProductBuyActions } from './ProductBuyActions'
import { ProductCarFit } from './ProductCarFit'
import { CompatValue } from './ProductCompat'
import { ProductDelivery, type DeliveryCopy } from './ProductDelivery'
import { ProductGallery, type Slide } from './ProductGallery'
import { ProductRecent } from './ProductRecent'
import { ProductRecommend, type DonorCard } from './ProductRecommend'
import { ProductReviews } from './ProductReviews'
import { ProductSpecList, type SpecRow } from './ProductSpecList'
import { CartAddButton, OemCopy, ViewItemTracker } from './ProductBits'

/**
 * Product page (DLSProduct) — server component. Resolves the gallery, the car-fit
 * row, the buy card, «Стан деталі» and «З цим товаром купують» (boughtTogether on
 * the fly, Р25/Р37). Sold/reserved parts keep a 200 and close the purchase (Р39).
 * Delivery & payment sections land in a follow-up (carrier/payment logo assets +
 * editable copy). Recommendation blocks (DLSRecommend/DLSRecent) follow too.
 */

const group = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
const uah = (n: number) => `${group(n)} ₴`

const mediaUrl = (m: number | Media | null | undefined): string | null => siteMediaUrl(m, ['card'])

/**
 * srcset of a gallery photo from the variants that exist (`w` = the variant's
 * real width) and its 400 square for the thumbnail rail. A single variant → no
 * srcset (the src alone).
 */
function galleryVariants(m: Media): { srcSet?: string; thumb?: string | null } {
  const thumb = m.sizes?.thumb?.url ? siteMediaUrl(m, ['thumb']) : null
  const list: [string | null, number | null | undefined][] = [
    [thumb, m.sizes?.thumb?.width],
    [m.sizes?.card?.url ? siteMediaUrl(m, ['card']) : null, m.sizes?.card?.width],
    [m.sizes?.gallery?.url ? siteMediaUrl(m, ['gallery']) : null, m.sizes?.gallery?.width],
  ]
  const parts = list.filter(([u, w]) => u && w).map(([u, w]) => `${u} ${w}w`)
  return { thumb, ...(parts.length > 1 ? { srcSet: parts.join(', ') } : {}) }
}

function modelShort(model: Model): string {
  const years = modelYears(model)
  return years ? `${model.name} ${years}` : model.name
}

/** "Ford Ranger 2006–2012" — brand + name + years, for the «Сумісність» list (Р53). */
function modelFull(model: Model): string {
  const brand = model.brand && typeof model.brand === 'object' ? (model.brand as Brand) : null
  return `${brand ? brand.name + ' ' : ''}${modelShort(model)}`.trim()
}

export function ProductView({
  product,
  pool,
  autoDescription,
  showManualDescription,
  category,
  typeModelCrumb = null,
  brandLogoById,
  delivery,
  prepaymentAmount,
  locale,
  specRu,
}: {
  product: Product
  pool: Product[]
  /** «Опис» paragraph built from the product data (owner 03.12). */
  autoDescription: string
  /** Whether the manual richText `description` is shown (flag on + has content). */
  showManualDescription: boolean
  category: { slug: string; name: string } | null
  /** «тип + модель» breadcrumb link, present only when that page is indexable (8c). */
  typeModelCrumb?: { name: string; href: string } | null
  delivery: DeliveryCopy
  /** Prepayment on offer (₴, `prepaymentOffer`) — null: the bulky line names full payment only. */
  prepaymentAmount?: number | null
  brandLogoById: Map<number, string | null>
  locale: Locale
  /** ru option labels for category characteristics (STAGE_RU_4); undefined on uk. */
  specRu?: SpecValueTable
}) {
  const prefix = locale === 'uk' ? '' : '/ru'

  // Payment benefit line (client 01.12): bulky parts need prepayment, small ones
  // may pay on delivery. Bulkiness = product override over its part type (§5).
  const partTypeBulky =
    product.partType && typeof product.partType === 'object'
      ? (product.partType as PartType).bulky
      : null
  const dict = getDictionary(locale)
  const t = dict.product
  const COND_LABEL: Record<string, string> = dict.condition
  const paymentLine = isBulky(product.bulkyOverride, partTypeBulky)
    ? prepaymentAmount
      ? t.payLineBulky.replace('{amount}', group(prepaymentAmount))
      : t.payLineBulkyFull
    : t.payLineSmall

  // Gallery slides: image photos first, inspection video (mp4) last.
  // Each photo: the card variant as src, plus the variants that exist as a srcset
  // (400 square / 800 card / 1600 gallery) and the 400 square for the thumbnail
  // rail (STAGE_SPEED_20).
  const photoSlides: Slide[] = []
  const photoMedia: Media[] = []
  let videoSrc: string | null = null
  for (const m of product.photos ?? []) {
    if (m && typeof m === 'object') {
      if (m.mimeType?.startsWith('video/')) videoSrc = m.url ?? null
      else {
        const u = siteMediaUrl(m, ['card'])
        if (u) {
          photoSlides.push({ src: u, isVideo: false, ...galleryVariants(m) })
          photoMedia.push(m)
        }
      }
    }
  }
  const slides: Slide[] = [...photoSlides]
  if (videoSrc)
    slides.push({
      src: photoSlides[0]?.src ?? '',
      thumb: photoSlides[0]?.thumb ?? null,
      isVideo: true,
      videoSrc,
    })

  // Model / brand / donor labels. The brand/model badge (above the title, in the
  // card and the sticky bar) falls back to the first «також підходить» model when
  // the part has no primary model (wheels/tyres by size, Р49) — never empty (point C).
  const ownModel =
    product.model && typeof product.model === 'object' ? (product.model as Model) : null
  const alsoFitsModelObjs = (product.alsoFits ?? []).filter(
    (m): m is Model => typeof m === 'object' && m !== null,
  )
  const model = ownModel ?? alsoFitsModelObjs[0] ?? null
  const brand =
    model && model.brand && typeof model.brand === 'object' ? (model.brand as Brand) : null
  const donorLabel = model ? `${brand ? brand.name + ' ' : ''}${modelShort(model)}`.trim() : ''
  const brandLogo = brand ? (brandLogoById.get(brand.id) ?? null) : null
  // «Сумісність» (Р53): own model + every alsoFits model, no cap, de-duplicated.
  const compatModels = [
    ...(model ? [modelFull(model)] : []),
    ...(product.alsoFits ?? [])
      .filter((m): m is Model => typeof m === 'object' && m !== null)
      .map(modelFull),
  ].filter((v, i, a) => v && a.indexOf(v) === i)

  const avail = availability({
    status: product.status,
    quantity: product.quantity,
    inReserve: product.inReserve ?? 0,
  })
  const oem = product.oem?.[0]?.number ?? null
  // Cross / replacement numbers (Р52) — rendered as a row in the «Характеристики»
  // list below (owner decision 25.11).
  const crossNums = (product.crossNumbers ?? [])
    .map((c) => c.number?.trim())
    .filter((n): n is string => !!n)
  const pickup =
    product.pickupPoint && typeof product.pickupPoint === 'object' ? product.pickupPoint : null
  const stockCity = pickup?.name ?? ''

  const promo =
    !!product.onSale && isOnSale(product.price, product.oldPrice) && avail === 'in_stock'
  const oldPrice = promo ? (product.oldPrice as number) : 0
  const priceHtml = uah(product.price)
  const oldPriceHtml = promo ? uah(oldPrice) : null

  // «З цим товаром купують» (Р37) — related types with the side condition, donor first.
  const reco = toReco(product)
  const recoPool = pool.map(toReco)
  const byId = new Map(pool.map((p) => [p.id, p]))
  const withItems = boughtTogether(reco, recoPool, relatedTypesOf(product), 3)
    .map((r) => byId.get(r.id))
    .filter((p): p is Product => !!p)
    .map((p) => {
      const pm = p.model && typeof p.model === 'object' ? (p.model as Model) : null
      const pb = pm && pm.brand && typeof pm.brand === 'object' ? (pm.brand as Brand) : null
      const firstPhoto = (p.photos ?? []).find(
        (m) => m && typeof m === 'object' && !m.mimeType?.startsWith('video/'),
      )
      return {
        sku: p.sku,
        href: `${prefix}/product/${p.slug ?? p.id}-${p.sku}`,
        name: p.name,
        photo: mediaUrl(firstPhoto),
        donor: pm ? `${pb ? pb.name + ' ' : ''}${modelShort(pm)}`.trim() : '',
        price: uah(p.price),
      }
    })

  // «Характеристики» list (owner decision 25.11, 03.12): Стан → Пробіг донора →
  // Сумісність → Крос-номери → Авто-донор → характеристики категорії + «Додатково».
  // The last block is `displaySpecRows` (`categorySpecRows` + value formatting)
  // — the single source shared with the quick-view (productCard.ts) so the two
  // never diverge; it appends the Prom
  // «Додатково» rows after the existing rows, dropping «Стан»/category-field
  // duplicates. Empty rows dropped by ProductSpecList. Placed under «Стан деталі».
  const donorObj =
    product.donor && typeof product.donor === 'object' ? (product.donor as Donor) : null
  const donorMileage = donorObj?.mileage ? t.km.replace('{n}', group(donorObj.mileage)) : null
  const specRows: SpecRow[] = [
    { k: t.specCondition, v: COND_LABEL[product.conditionLabel] },
    ...(donorMileage ? [{ k: t.specMileage, v: donorMileage }] : []),
    ...(compatModels.length ? [{ k: t.specCompat, v: <CompatValue models={compatModels} /> }] : []),
    ...(crossNums.length ? [{ k: t.specCross, v: crossNums.join(', ') }] : []),
    ...(donorObj ? [{ k: t.specDonor, v: donorLabel }] : []),
    ...displaySpecRows(product, specRu),
  ]
  // Defect box (owner decision): shown only for «Б/в, з дефектами» — text from
  // conditionText, photos from defectPhotos. No new field (export `critical` was demo).
  const isDefects = product.conditionLabel === 'used_defects'
  const defectImgs = (product.defectPhotos ?? [])
    .map((m) => siteMediaUrl(m, ['card']))
    .filter((u): u is string => !!u)
  // «Опис» (owner 03.12): auto paragraph built from the product data, then the
  // condition text (unless it is a bare label / the «Стан» value — the chip
  // already shows that), then the manual description only when the product opts
  // in. The section is shown whenever any of them has content.
  const hasDesc = showManualDescription && hasRichText(product.description)
  const condText = condTextToShow(product.conditionText, COND_LABEL[product.conditionLabel])
  const showCond =
    !!autoDescription || hasDesc || !!condText || (isDefects && defectImgs.length > 0)

  // «Може знадобитися» (5a): alternatives (OEM/cross within type + model, Р44/Р52)
  // and the donor's other in-stock parts (fromSameCar, Р50). Mapped to card data
  // over the in-stock pool; brand logo resolved from the id map (pool is depth 1).
  const cardOf = (p: Product | undefined): ProductCardData | null => {
    if (!p) return null
    const card = toProductCardData(p, locale, () => null, specRu)
    const m = p.model && typeof p.model === 'object' ? (p.model as Model) : null
    const bId = m ? (typeof m.brand === 'object' ? (m.brand as Brand).id : m.brand) : null
    card.brandLogo = bId != null ? (brandLogoById.get(bId as number) ?? null) : null
    return card
  }
  const altCards = alternatives(reco, recoPool, 6)
    .map((r) => cardOf(byId.get(r.id)))
    .filter((c): c is ProductCardData => !!c)
  // Tab title by the pool it draws from (owner 14.12): donor / model / no model.
  const sameCarLabel = sameCarTitle(sameCarMode(reco, recoPool), carLabel(model), {
    sameDonor: t.recoSameDonor,
    sameModel: t.recoSameModel,
    similar: t.recoSimilar,
  })
  const sameCarCards = fromSameCar(reco, recoPool, 8)
    .map((r) => cardOf(byId.get(r.id)))
    .filter((c): c is ProductCardData => !!c)
  const donorIdOf = (p: Product) => (typeof p.donor === 'object' ? p.donor?.id : p.donor)
  const donorPartsCount = donorObj ? pool.filter((p) => donorIdOf(p) === donorObj.id).length : 0
  const donorPhoto =
    donorObj && typeof donorObj.photo === 'object' ? siteMediaUrl(donorObj.photo, ['card']) : null
  const donorCard: DonorCard | null = donorObj
    ? {
        photo: donorPhoto,
        title: donorLabel || donorObj.label,
        subtitle: donorObj.year ? t.year.replace('{year}', String(donorObj.year)) : null,
        partsCount: donorPartsCount,
        partsLabel: t.donorParts,
        href:
          brand?.slug && model?.slug
            ? `${prefix}/brand/${brand.slug}/${model.slug}`
            : `${prefix}/catalog`,
      }
    : null

  const favItem: ProductCardData = {
    id: product.sku,
    href: `${prefix}/product/${product.slug ?? product.id}-${product.sku}`,
    name: product.name,
    oem,
    sku: product.sku,
    price: product.price,
    oldPrice: product.onSale && isOnSale(product.price, product.oldPrice) ? product.oldPrice : null,
    model: model ? modelShort(model) : '',
    category: category?.name ?? null,
    compat: compatModels,
    warrantyDays: product.warrantyDays,
    brandLogo,
    status: avail === 'sold' ? 'sold' : 'in_stock',
    availability: avail === 'hidden' ? 'in_stock' : avail,
    photos: photoSlides.length ? photoSlides.map((sl) => sl.src) : [''],
    ...(photoMedia.length && photoMedia.every(hasDerivedThumb) ? { thumbs: true } : {}),
    city: stockCity,
    specs: [],
  }

  return (
    <main className="dls-pd dls-sections">
      <ViewItemTracker item={favItem} />
      <Container>
        <nav aria-label={dict.common.breadcrumbs} className="dls-pd__crumbs">
          <Link href={`${prefix}/`} className="dls-pd__crumbLink">
            {dict.common.home}
          </Link>
          <span aria-hidden>/</span>
          <Link href={`${prefix}/catalog`} className="dls-pd__crumbLink">
            {dict.catalog.crumb}
          </Link>
          {category ? (
            <>
              <span aria-hidden>/</span>
              <Link href={`${prefix}/catalog/${category.slug}`} className="dls-pd__crumbLink">
                {category.name}
              </Link>
            </>
          ) : null}
          {typeModelCrumb ? (
            <>
              <span aria-hidden>/</span>
              <Link href={typeModelCrumb.href} className="dls-pd__crumbLink">
                {typeModelCrumb.name}
              </Link>
            </>
          ) : null}
          <span aria-hidden>/</span>
          <span aria-current="page">{product.name}</span>
        </nav>

        <div className="dls-pd__layout">
          <div className="dls-pd__galCol">
            <ProductGallery
              slides={slides}
              imageAlt={productImageAlt(product)}
              missingAlt={t.photoMissingAlt}
              seasonalDecor={!!product.seasonalDecor}
            />
          </div>

          <div className="dls-pd__panel">
            {/* head: brand/fit, title, OEM, stock */}
            <div className="dls-pd__head">
              <ProductCarFit brandLogo={brandLogo} donorLabel={donorLabel} />
              <h1 className="dls-pd__title">{product.name}</h1>
              {/* Article, then OEM — two tiles in a row (owner 07.12): label left,
                  value right, copy button with its own toast. The article tile is
                  same white tile as the buy card (batch 15); no OEM → the article alone;
                  stacked on phones. Quick view keeps the text row. */}
              <div className="dls-pd__ids">
                <div className="dls-pd__id dls-pd__id--sku">
                  <span className="dls-pd__idLabel">{t.article}</span>
                  <span className="dls-pd__idValue">{product.sku}</span>
                  <OemCopy value={product.sku} label={t.article} />
                </div>
                {oem ? (
                  <div className="dls-pd__id">
                    <span className="dls-pd__idLabel">OEM</span>
                    <span className="dls-pd__idValue">{oem}</span>
                    <OemCopy value={oem} label="OEM" />
                  </div>
                ) : null}
              </div>
              <div className="dls-pd__plates">
                {avail === 'in_stock' ? (
                  <span className="dls-pd__stock dls-pd__stock--in">
                    <span aria-hidden className="dls-pd__dot" />
                    {t.inStock}
                    {stockCity ? `, ${stockCity}` : ''}
                  </span>
                ) : avail === 'reserved' ? (
                  <span className="dls-pd__stock dls-pd__stock--reserved">{t.reserved}</span>
                ) : (
                  <span className="dls-pd__stock dls-pd__stock--sold">{t.sold}</span>
                )}
              </div>
            </div>

            {/* buy card */}
            <section aria-label={t.buy} className="dls-pd__buy">
              <div className="dls-pd__price">
                {oldPriceHtml ? <span className="dls-pd__priceOld">{oldPriceHtml}</span> : null}
                <span className="dls-pd__priceNow">{priceHtml}</span>
                {promo ? (
                  <span className="dls-pd__priceBadge">
                    −{discountPercent(product.price, product.oldPrice)}%
                  </span>
                ) : null}
              </div>
              <ProductBuyActions
                item={favItem}
                availability={avail}
                priceHtml={priceHtml}
                oldPriceHtml={oldPriceHtml}
                donorLabel={donorLabel}
                brandLogo={brandLogo}
              />
              <div aria-hidden className="dls-pd__rule" />
              <ul aria-label={t.benefits} className="dls-pd__benefits">
                {BENEFITS.map((b) => (
                  <li key={b.key}>
                    {b.icon}
                    <span>{t[b.key]}</span>
                  </li>
                ))}
                <li>
                  {PAYMENT_ICON}
                  <span>{paymentLine}</span>
                </li>
              </ul>
            </section>

            {/* condition */}
            {showCond ? (
              <section aria-labelledby="pd-cond" className="dls-pd__cond">
                <div className="dls-pd__condHead">
                  <h2 id="pd-cond" className="dls-pd__h2">
                    {t.description}
                  </h2>
                  {product.conditionLabel === 'used_checked' ? (
                    <span className="dls-pd__condChip dls-pd__condChip--ok">
                      <svg viewBox="0 0 24 24" aria-hidden>
                        <path
                          d="M20 6 9 17l-5-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      {t.checked}
                    </span>
                  ) : (
                    <span className="dls-pd__condChip">{COND_LABEL[product.conditionLabel]}</span>
                  )}
                </div>
                {/* Auto paragraph from the product data (owner 03.12) — server
                    rendered, server HTML, no name repeat. */}
                {autoDescription ? <p className="dls-pd__condText">{autoDescription}</p> : null}
                {isDefects ? (
                  <>
                    {condText ? (
                      <div className="dls-pd__defect">
                        <svg viewBox="0 0 24 24" aria-hidden>
                          <circle
                            cx="12"
                            cy="12"
                            r="10"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2}
                          />
                          <path
                            d="M12 8v4"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2}
                            strokeLinecap="round"
                          />
                          <path
                            d="M12 16h.01"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2}
                            strokeLinecap="round"
                          />
                        </svg>
                        <p>{condText}</p>
                      </div>
                    ) : null}
                    {defectImgs.length ? (
                      <div className="dls-pd__defectPhotos">
                        {defectImgs.map((src) => (
                          // eslint-disable-next-line @next/next/no-img-element -- defect thumbnail
                          <img key={src} src={src} alt={t.defectPhoto} />
                        ))}
                      </div>
                    ) : null}
                  </>
                ) : condText ? (
                  <p className="dls-pd__condText">{condText}</p>
                ) : null}
                {/* Manual richText description last, only when the product opts in. */}
                {hasDesc ? (
                  <div className="dls-pd__desc">
                    <RichText content={product.description} locale={locale} />
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* characteristics list — Р52/Р53 live here (owner decision 25.11) */}
            <ProductSpecList rows={specRows} title={t.specs} />

            {/* delivery + payment (texts from settings, logos static — owner 26.11) */}
            <ProductDelivery
              delivery={delivery}
              pickup={
                pickup
                  ? {
                      name: pickup.name,
                      address: pickup.address,
                      hours: formatScheduleLines(pickup.schedule, locale).join('\n'),
                    }
                  : null
              }
              warrantyDays={product.warrantyDays}
              locale={locale}
            />

            {/* bought together (boughtTogether) */}
            {withItems.length ? (
              <section aria-labelledby="pd-with" className="dls-pd__with">
                <h2 id="pd-with" className="dls-pd__h2">
                  {t.boughtTogether}
                </h2>
                <div className="dls-pd__withList">
                  {withItems.map((w, i) => (
                    <div
                      key={w.sku}
                      className="dls-pd__withRow"
                      data-last={i === withItems.length - 1 ? 'true' : 'false'}
                    >
                      <span className="dls-pd__withPhoto">
                        {w.photo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={w.photo} alt="" />
                        ) : null}
                      </span>
                      <span className="dls-pd__withInfo">
                        <Link href={w.href} className="dls-pd__withName">
                          {w.name}
                        </Link>
                        <span className="dls-pd__withDonor">{w.donor}</span>
                      </span>
                      <span className="dls-pd__withPrice">{w.price}</span>
                      <CartAddButton label={t.addToCartNamed.replace('{name}', w.name)} />
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </Container>

      {/* «Може знадобитися» — alternatives (cross-aware, Р52) + donor's parts (5a) */}
      <ProductRecommend
        sameCar={sameCarCards}
        sameCarLabel={sameCarLabel}
        alternatives={altCards}
        donor={donorCard}
        ownModelSlug={model?.slug ?? null}
        currentSku={product.sku}
        locale={locale}
      />

      {/* «Відгуки покупців» (DLSReviews) — this product's published reviews;
          hidden when there are none. Export order: Recommend → Reviews → Recent. */}
      <ProductReviews productId={product.id} locale={locale} />

      {/* «Ви дивилися» (5b) — recently-viewed rail (localStorage) */}
      <ProductRecent currentSku={product.sku} locale={locale} />
    </main>
  )
}

// Texts from the dictionary of the page locale (STAGE_RU_4).
const BENEFITS: {
  key: 'benefitCheck' | 'benefitReturn' | 'benefitDispatch'
  icon: React.ReactNode
}[] = [
  {
    key: 'benefitCheck',
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="dls-pd__benIco">
        <path
          d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    key: 'benefitReturn',
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="dls-pd__benIco">
        <path
          d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M21 3v5h-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M8 16H3v5"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    key: 'benefitDispatch',
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="dls-pd__benIco">
        <path
          d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M15 18H9"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="17" cy="18" r="2" fill="none" stroke="currentColor" strokeWidth={1.75} />
        <circle cx="7" cy="18" r="2" fill="none" stroke="currentColor" strokeWidth={1.75} />
      </svg>
    ),
  },
]

// Payment line is rendered separately — its copy is bulky-dependent (client
// 01.12), so the text comes from the dictionary at render time, icon stays fixed.
const PAYMENT_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden className="dls-pd__benIco">
    <rect
      x="2"
      y="5"
      width="20"
      height="14"
      rx="2"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M2 10h20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)
