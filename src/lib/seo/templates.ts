import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { modelDisplayName, modelYears, positionLabel } from '@/lib/rules'
import type { Position } from '@/lib/rules/position'
import type { Brand, Category, Model, PartType, PickupPoint, Product } from '@/payload-types'

/**
 * SEO title/description templates (Stage 8b, DEV_CONTEXT §8). Templates live in
 * the `seo` Payload global (editable per locale); these constants are the code
 * defaults used when the admin leaves a field empty, and the single source of
 * truth for the global's `defaultValue`s. Facts are substituted from product /
 * listing data and `settings` only — nothing is invented (CLAUDE.md).
 *
 * Tokens are `{name}` style. A token that resolves to an empty string is dropped
 * and the surrounding separators are cleaned up (`render`), so one template
 * works whether or not the optional fact (years, OEM, position…) is present.
 * Output is clamped to the recommended lengths without cutting a word.
 */

export const TITLE_MAX = 60
export const DESC_MAX = 155

const SITE = 'DLSAuto'

/** The template keys stored in the `seo` global (one pair per page type). */
export const SEO_TEMPLATE_KEYS = [
  'homeTitle',
  'homeDescription',
  'categoryTitle',
  'categoryDescription',
  'brandTitle',
  'brandDescription',
  'modelTitle',
  'modelDescription',
  'partTypeModelTitle',
  'partTypeModelDescription',
  'productTitle',
  'productDescription',
  'productSoldTitle',
  'productSoldDescription',
  'pageTitle',
  'pageDescription',
] as const

export type SeoTemplateKey = (typeof SEO_TEMPLATE_KEYS)[number]

/** Code defaults (uk). Payload `fallback: true` serves these for ru until the
 * admin fills the ru template. Tokens: see the per-type comments / admin hints. */
export const SEO_DEFAULTS: Record<SeoTemplateKey, string> = {
  // Home — no data tokens (uses the shop's own copy).
  homeTitle: 'DLSAuto — вживані автозапчастини з власної розбірки',
  homeDescription:
    'Інтернет-магазин вживаних автозапчастин із власної розбірки. Перевірені деталі з фото, гарантія, відправка в день замовлення. Запоріжжя.',
  // Category listing — {category} {count}
  categoryTitle: '{category} — вживані запчастини — DLSAuto',
  categoryDescription:
    'Вживані деталі категорії «{category}» з власної розбірки DLSAuto. {count} — перевірені, з фото, гарантія. Запоріжжя.',
  // Brand listing — {brand} {count}
  brandTitle: 'Запчастини {brand} б/в — DLSAuto',
  brandDescription:
    'Вживані запчастини {brand} з власної розбірки. {count} у наявності, з фото та гарантією. Відправка в день замовлення.',
  // Model listing — {brand} {model} {years} {count}
  modelTitle: 'Запчастини {brand} {model} {years} б/в — DLSAuto',
  modelDescription:
    'Вживані запчастини на {brand} {model} {years} з власної розбірки. {count} у наявності, перевірені, з фото та гарантією.',
  // Part type + model landing — {partType} {brand} {model} {years} {count}. Years
  // are kept so two generations of one model get distinct titles (Stage 8c).
  partTypeModelTitle: '{partType} {brand} {model} {years} б/в — DLSAuto',
  partTypeModelDescription:
    '{partType} на {brand} {model} {years} — вживані, {count} у наявності. Перевірені, з фото, гарантія, відправка в день замовлення.',
  // Product — {name} leads (it encodes type/brand/model/OEM); the {sku} that
  // follows is the unique discriminator. The catalog genuinely lists the same
  // used part as several units with an identical name+OEM, so without {sku}
  // their titles collapse to duplicates (owner decision 01.12). productMeta
  // shortens {name} so the full {sku} always survives the 60-char clamp.
  productTitle: '{name} · {sku} — DLSAuto',
  //
  // Description (SEO C1, owner 15.12): the first sentence names the part and
  // always carries {sku} — physically identical units (same name, OEM, price)
  // otherwise share one description. ` | ` gives fallbacks for that sentence
  // (first variant whose tokens all resolve wins): no position → without it;
  // no model ({car} empty) → the product's own {name}. The tail (city, dispatch)
  // is what the 155-char clamp cuts, never the name or the {sku}.
  productDescription:
    '{partType} {position} на {car}, артикул {sku}. | {partType} на {car}, артикул {sku}. | {name}, артикул {sku}. {condition}. {oem} {price} {city}. Перевірена деталь з фото, гарантія, відправка в день замовлення.',
  // Sold product — its own template (part sold, alternatives exist)
  productSoldTitle: '{name} — продано · {sku} — DLSAuto',
  productSoldDescription:
    '{name} — продано, артикул {sku}. Подивіться схожі вживані запчастини {brand} {model} у наявності на DLSAuto.',
  // Static CMS page fallback — {title}
  pageTitle: '{title} — DLSAuto',
  pageDescription: 'Вживані автозапчастини з власної розбірки DLSAuto — Запоріжжя.',
}

/** Previous product description templates (before SEO C1) — what
 * `apply:seo-c1` replaces in the global when nobody has edited them by hand. */
export const SEO_DEFAULTS_BEFORE_C1: Partial<Record<SeoTemplateKey, string>> = {
  productDescription:
    '{partType} {position} на {brand} {model} {years}. {condition}. {oem} {price} {city}. Перевірена деталь з фото, гарантія, відправка в день замовлення.',
  productSoldDescription:
    '{name} — продано. Подивіться схожі вживані запчастини {brand} {model} у наявності на DLSAuto.',
}

const TOKEN_RE = /\{(\w+)\}/g
const filled = (v: string | null | undefined): boolean => (v ?? '').trim() !== ''

/**
 * Resolve ` | ` fallbacks — the same rule as the auto-description lines
 * (src/lib/auto-description.ts): within one sentence, the first variant whose
 * every token resolves wins; if none does, the last variant is used (and its
 * empty tokens are dropped as usual). Sentences end at `.`/`!`/`?` followed by a
 * space that does not start another variant. A template without ` | ` is
 * returned unchanged.
 */
function pickVariants(template: string, vars: Record<string, string | null | undefined>): string {
  if (!template.includes(' | ')) return template
  return template
    .split(/(?<=[.!?])\s+(?!\|)/)
    .map((sentence) => {
      const variants = sentence.split(/\s+\|\s+/)
      if (variants.length === 1) return sentence
      const ok = variants.find((v) => [...v.matchAll(TOKEN_RE)].every((m) => filled(vars[m[1]])))
      return ok ?? variants[variants.length - 1]
    })
    .join(' ')
}

/** Replace `{token}`s, drop empties, tidy the separators/punctuation they leave. */
export function render(template: string, vars: Record<string, string | null | undefined>): string {
  const out = pickVariants(template, vars).replace(TOKEN_RE, (_, k: string) =>
    (vars[k] ?? '').trim(),
  )
  return out
    .replace(/«\s*»/g, '') // empty «quotes» left by a missing token
    .replace(/\(\s*\)/g, '') // empty (parens)
    .replace(/\s+на(?=\s*[.,;]|\s*$)/giu, '') // "{part} на {brand}" with no brand → drop dangling preposition
    .replace(/\s+([,.;:!?»])/g, '$1') // space before punctuation
    .replace(/,(?:\s*,)+/g, ',') // ", ," left by an empty token between commas
    .replace(/([«(])\s+/g, '$1') // space after opening quote/paren
    .replace(/(?:[.!?]\s*){2,}/g, '. ') // ". ." → ". " (dropped sentence)
    .replace(/(?:\s*[–—·|]\s*){2,}/g, ' — ') // doubled dash separators
    .replace(/\s{2,}/g, ' ') // collapse runs of spaces
    .replace(/^[\s–—·|,.;:]+/, '') // leading separators
    .replace(/[\s–—·|,;:]+$/, '') // trailing separators (keep a final period)
    .trim()
}

/** Clamp to `max` chars on a word boundary, appending an ellipsis when cut. */
export function clamp(text: string, max: number): string {
  const s = text.replace(/\s+/g, ' ').trim()
  if (s.length <= max) return s
  const hard = s.slice(0, max - 1)
  const lastSpace = hard.lastIndexOf(' ')
  const body = lastSpace > max * 0.5 ? hard.slice(0, lastSpace) : hard
  return body.replace(/[\s\-–—·|/,.;:]+$/u, '') + '…'
}

/** Render a template then clamp — the shared path for every title/description. */
function fill(
  template: string,
  vars: Record<string, string | null | undefined>,
  max: number,
): string {
  return clamp(render(template, vars), max)
}

/**
 * Product title: like `fill`, but shortens `{name}` first so the rest of the
 * rendered template (notably the unique `{sku}`) always survives the clamp.
 * Without this a long name would push `{sku}` past `max` and get cut, letting
 * two same-named units collide again.
 */
function fillProductTitle(
  template: string,
  vars: Record<string, string | null | undefined>,
  max: number,
): string {
  const SENTINEL = '' // 1-char stand-in to measure the non-name overhead
  const overhead = render(template, { ...vars, name: SENTINEL }).length - 1
  // Leave a char of slack so a clamp ellipsis on the name can't crowd out {sku}.
  const room = Math.max(0, max - overhead - 1)
  const name = clamp(vars.name ?? '', room)
  return clamp(render(template, { ...vars, name }), max)
}

// ---------------------------------------------------------------- extractors
const obj = <T>(v: number | T | null | undefined): T | null =>
  v && typeof v === 'object' ? (v as T) : null

/**
 * Short label for a product's condition in the page language (dictionary
 * `condition` — the same labels as the «Стан» chip); empty/unknown → «Б/в».
 */
export function conditionLabel(
  value: Product['conditionLabel'] | null | undefined,
  locale: Locale,
): string {
  const labels = getDictionary(locale).condition as Record<string, string>
  return labels[value ?? 'used'] ?? labels.used
}

/** Position label for prose: '' instead of the '—' UI placeholder when unset. */
function positionDisplay(value: Position | null | undefined, locale: Locale): string {
  const label = positionLabel(value, locale)
  return label === '—' ? '' : label
}

/** First OEM number as an "OEM 12345" phrase, or '' when none. */
function oemPhrase(product: Product): string {
  const n = product.oem?.find((o) => o?.number)?.number?.trim()
  return n ? `OEM ${n}.` : ''
}

/** Price as a "3 200 ₴" phrase. `render`/`clamp` normalize the grouping space. */
function pricePhrase(price: number | null | undefined): string {
  if (price == null) return ''
  return `${price.toLocaleString('uk-UA')} ₴`
}

/** City the part ships from: its pickup point, else the default one. */
function cityPhrase(product: Product, defaults?: PickupPoint[]): string {
  const pp = obj<PickupPoint>(product.pickupPoint)
  if (pp?.name) return pp.name
  const def = defaults?.find((p) => p.isDefault) ?? defaults?.[0]
  return def?.name ?? ''
}

export type Meta = { title: string; description: string }

/** Pick override (manual seo field) → global template → code default. */
function pick(
  key: SeoTemplateKey,
  global: Partial<Record<SeoTemplateKey, string | null>> | null | undefined,
): string {
  return global?.[key]?.trim() || SEO_DEFAULTS[key]
}

export type SeoGlobal = Partial<Record<SeoTemplateKey, string | null>> | null | undefined

// ---------------------------------------------------------------- builders

/** Home page title/description. `page` carries the optional manual overrides. */
export function homeMeta(
  seo: SeoGlobal,
  manual?: { seoTitle?: string | null; seoDescription?: string | null },
): Meta {
  return {
    title: clamp(manual?.seoTitle?.trim() || pick('homeTitle', seo), TITLE_MAX),
    description: clamp(manual?.seoDescription?.trim() || pick('homeDescription', seo), DESC_MAX),
  }
}

/** Category listing. `count` is the in-stock parts count ("12 деталей"). */
export function categoryMeta(seo: SeoGlobal, cat: Category, countLabel: string): Meta {
  const vars = { category: cat.name, count: countLabel }
  return {
    title: cat.seoTitle?.trim()
      ? clamp(cat.seoTitle.trim(), TITLE_MAX)
      : fill(pick('categoryTitle', seo), vars, TITLE_MAX),
    description: cat.seoDescription?.trim()
      ? clamp(cat.seoDescription.trim(), DESC_MAX)
      : fill(pick('categoryDescription', seo), vars, DESC_MAX),
  }
}

/** Brand listing. */
export function brandMeta(seo: SeoGlobal, brand: Brand, countLabel: string): Meta {
  const vars = { brand: brand.name, count: countLabel }
  return {
    title: fill(pick('brandTitle', seo), vars, TITLE_MAX),
    description: fill(pick('brandDescription', seo), vars, DESC_MAX),
  }
}

/** Model (generation) listing. */
export function modelMeta(seo: SeoGlobal, brand: Brand, model: Model, countLabel: string): Meta {
  const vars = {
    brand: brand.name,
    model: modelDisplayName(model),
    years: modelYears(model),
    count: countLabel,
  }
  return {
    title: fill(pick('modelTitle', seo), vars, TITLE_MAX),
    description: fill(pick('modelDescription', seo), vars, DESC_MAX),
  }
}

/** Part type + model landing (Stage 8c). Years kept so generations don't collide. */
export function partTypeModelMeta(
  seo: SeoGlobal,
  partType: Pick<PartType, 'name'>,
  brand: Brand,
  model: Model,
  countLabel: string,
): Meta {
  const vars = {
    partType: partType.name,
    brand: brand.name,
    model: modelDisplayName(model),
    years: modelYears(model),
    count: countLabel,
  }
  return {
    title: fill(pick('partTypeModelTitle', seo), vars, TITLE_MAX),
    description: fill(pick('partTypeModelDescription', seo), vars, DESC_MAX),
  }
}

/**
 * Product page. Uses the sold template when the part is sold, otherwise the
 * in-stock template. Manual `seoTitle`/`seoDescription` on the product win.
 */
export function productMeta(
  seo: SeoGlobal,
  product: Product,
  opts: { sold: boolean; pickupPoints?: PickupPoint[]; locale: Locale },
): Meta {
  const model = obj<Model>(product.model)
  const brand = model ? obj<Brand>(model.brand) : null
  const partType = obj<PartType>(product.partType)
  const vars = {
    name: product.name,
    sku: product.sku,
    partType: partType?.name ?? '',
    // positionLabel yields '—' (a UI-table placeholder) when there is no
    // position; in prose that would leave a stray dash, so drop it.
    position: positionDisplay(product.position as Position | null | undefined, opts.locale),
    brand: brand?.name ?? '',
    model: model ? modelDisplayName(model) : '',
    years: model ? modelYears(model) : '',
    // Brand + model + years in one token — empty without a model, which is what
    // the description's ` | ` fallback keys on (SEO C1).
    car: model
      ? [brand?.name, modelDisplayName(model), modelYears(model)].filter(Boolean).join(' ')
      : '',
    oem: oemPhrase(product),
    price: pricePhrase(product.price),
    city: cityPhrase(product, opts.pickupPoints),
    condition: conditionLabel(product.conditionLabel, opts.locale),
  }
  const titleKey: SeoTemplateKey = opts.sold ? 'productSoldTitle' : 'productTitle'
  const descKey: SeoTemplateKey = opts.sold ? 'productSoldDescription' : 'productDescription'
  return {
    title: product.seoTitle?.trim()
      ? clamp(product.seoTitle.trim(), TITLE_MAX)
      : fillProductTitle(pick(titleKey, seo), vars, TITLE_MAX),
    description: product.seoDescription?.trim()
      ? clamp(product.seoDescription.trim(), DESC_MAX)
      : fill(pick(descKey, seo), vars, DESC_MAX),
  }
}

/** Static CMS page fallback (used when the page has no manual seo fields). */
export function pageMeta(
  seo: SeoGlobal,
  page: { title: string; seoTitle?: string | null; seoDescription?: string | null },
): Meta {
  const vars = { title: page.title, site: SITE }
  return {
    title: page.seoTitle?.trim()
      ? clamp(page.seoTitle.trim(), TITLE_MAX)
      : fill(pick('pageTitle', seo), vars, TITLE_MAX),
    description: page.seoDescription?.trim()
      ? clamp(page.seoDescription.trim(), DESC_MAX)
      : fill(pick('pageDescription', seo), vars, DESC_MAX),
  }
}

/** Alt text for a product image (Stage 8b §4): "{type} {brand} {model}" → name. */
export function productImageAlt(product: Product): string {
  const model = obj<Model>(product.model)
  const brand = model ? obj<Brand>(model.brand) : null
  const partType = obj<PartType>(product.partType)
  const parts = [partType?.name, brand?.name, model ? modelDisplayName(model) : null].filter(
    (s): s is string => !!s,
  )
  return parts.length ? parts.join(' ') : product.name
}
