import type { LexRoot } from '@/components/ui/RichText'
import type { Locale } from '@/i18n/config'
import { getDictionary } from '@/i18n/dictionaries'
import { modelYears, positionLabel } from '@/lib/rules'
import { pluralWord } from '@/lib/rules/plural'
import type { Position } from '@/lib/rules/position'
import { conditionLabel } from '@/lib/seo/templates'
import type { Brand, Donor, Model, PickupPoint, Product } from '@/payload-types'

/**
 * Auto product description (owner 03.12, DEV_CONTEXT §5). The site builds the
 * «Опис» paragraph from the product's own data at render time — the text is NOT
 * stored on the product, so every part has one (imported, client table, or made
 * in the admin). Prom's chopped descriptions are no longer shown by default.
 *
 * The template lives in the `seo` global (editable per locale, same token `{x}`
 * substitution as the title/description templates). These constants are the
 * code defaults used when the admin leaves the field empty, and the single
 * source of truth for the global's `defaultValue`s. Facts come only from the
 * product and `settings` — nothing is invented (CLAUDE.md): a token with no
 * value drops its sentence.
 *
 * Render model (differs from the SEO one): the template is a list of sentences,
 * one per line. A line whose every `{token}` resolves is kept; a line with any
 * empty token drops whole. A line may carry fallbacks separated by ` | ` — the
 * first variant whose tokens all resolve wins. Surviving lines join into one
 * paragraph. Wording avoids agreeing in gender/case with the part name
 * («вживана/вживаний» is forbidden), so one template fits every part type.
 */

export const AUTO_DESC_KEYS = ['productAutoDescription', 'productAutoDescriptionSold'] as const
export type AutoDescKey = (typeof AUTO_DESC_KEYS)[number]

/** The starter / default in-stock template (also the global's defaultValue). */
export const AUTO_DESC_DEFAULT = [
  '{partType} для {car}. | {name}.',
  'Розташування: {position}.',
  'Підходить також на: {alsoFits}.',
  'Характеристики: {specs}.',
  'Стан: {condition}.',
  'Знято з авто {donorYear} року, пробіг {donorMileage} км.',
  'Оригінальний номер (OEM): {oem}.',
  'Артикул: {sku}.',
  'Гарантія: {warranty}.',
  'Деталь на складі: {city}.',
  'Відправляємо Новою поштою та Delivery по всій Україні; замовлення до {shipTime} — відправка того ж дня.',
].join('\n')

/** Sold-part template: the same sentences without warranty, warehouse, dispatch. */
export const AUTO_DESC_SOLD_DEFAULT = [
  '{partType} для {car}. | {name}.',
  'Розташування: {position}.',
  'Підходить також на: {alsoFits}.',
  'Характеристики: {specs}.',
  'Стан: {condition}.',
  'Знято з авто {donorYear} року, пробіг {donorMileage} км.',
  'Оригінальний номер (OEM): {oem}.',
  'Артикул: {sku}.',
].join('\n')

export const AUTO_DESC_DEFAULTS: Record<AutoDescKey, string> = {
  productAutoDescription: AUTO_DESC_DEFAULT,
  productAutoDescriptionSold: AUTO_DESC_SOLD_DEFAULT,
}

export type AutoDescVars = Record<string, string | null | undefined>

const filled = (v: string | null | undefined): boolean => (v ?? '').trim() !== ''
const TOKEN_RE = /\{(\w+)\}/g

/** Render one sentence: the first ` | ` variant whose every token resolves, else null. */
function renderLine(line: string, vars: AutoDescVars): string | null {
  for (const variant of line.split(' | ')) {
    const tokens = [...variant.matchAll(TOKEN_RE)].map((m) => m[1])
    if (tokens.every((t) => filled(vars[t]))) {
      return variant.replace(TOKEN_RE, (_, k: string) => (vars[k] ?? '').trim()).trim()
    }
  }
  return null
}

/** Render a template (lines) into one paragraph, dropping lines with empty tokens. */
export function renderAutoDescription(template: string, vars: AutoDescVars): string {
  return template
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => renderLine(l, vars))
    .filter((s): s is string => !!s && s.trim() !== '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// ---------------------------------------------------------------- extractors
const obj = <T>(v: number | T | null | undefined): T | null =>
  v && typeof v === 'object' ? (v as T) : null

/** "120 000" — thousands grouped with a space, same as prices/mileage on site. */
const group = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

/** Position label for prose: '' instead of the '—' UI placeholder when unset. */
function positionDisplay(value: Position | null | undefined, locale: Locale): string {
  const label = positionLabel(value, locale)
  return label === '—' ? '' : label
}

/**
 * Car label: brand + model + years, as in the product card badge (no years when
 * none). Also the «Ще на {car}» tab title on the product page (owner 14.12).
 */
export function carLabel(model: Model | null): string {
  if (!model) return ''
  const brand = obj<Brand>(model.brand)
  const years = modelYears(model)
  return `${brand ? brand.name + ' ' : ''}${model.name}${years ? ' ' + years : ''}`.trim()
}

/** Warranty as "14 днів" / "14 дней" with the locale's word form; '' when 0 (no warranty). */
function warrantyPhrase(days: number | null | undefined, locale: Locale): string {
  if (!days || days <= 0) return ''
  return `${days} ${pluralWord(locale, days, getDictionary(locale).plural.days)}`
}

/** Plain text of a Lexical document — for the schema.org description, not display. */
export function richTextToText(content: LexRoot): string {
  const walk = (node: { type?: string; text?: unknown; children?: unknown }): string => {
    if (node.type === 'text') return String(node.text ?? '')
    const kids = Array.isArray(node.children) ? (node.children as (typeof node)[]) : []
    return kids.map(walk).join('')
  }
  const blocks = content?.root?.children ?? []
  return blocks
    .map((b) => walk(b).trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Collect the substitution values from a product (DEV_CONTEXT §5 value rules).
 * `cutoffHour` is `settings.dispatchCutoffHour`; `defaultCity` is the fallback
 * pickup-point name when the part has no own point. Relations must be populated
 * (page / admin fetch at depth 2).
 */
export function buildProductAutoDescVars(
  product: Product,
  opts: { locale: Locale; cutoffHour?: number | null; defaultCity?: string | null },
): AutoDescVars {
  const { locale } = opts
  const ownModel = obj<Model>(product.model)
  const alsoFitsModels = (product.alsoFits ?? [])
    .map((m) => obj<Model>(m))
    .filter((m): m is Model => !!m)
  // Badge model falls back to the first «також підходить» when there is no
  // primary model (wheels/tyres by size, Р49) — matches the card.
  const model = ownModel ?? alsoFitsModels[0] ?? null
  const donor = obj<Donor>(product.donor)
  const pickup = obj<PickupPoint>(product.pickupPoint)

  // {alsoFits}: up to 5 models, then «та інші» / «и другие» (dictionary `autoDesc`).
  const fitLabels = alsoFitsModels.map((m) => carLabel(m)).filter(Boolean)
  const alsoFits = fitLabels.length
    ? fitLabels.slice(0, 5).join(', ') +
      (fitLabels.length > 5 ? ' ' + getDictionary(locale).autoDesc.andOthers : '')
    : ''

  // {specs}: filled category spec values as «назва: значення», comma-separated.
  const specs = (product.specValues ?? [])
    .map((s) => (filled(s.label) && filled(s.value) ? `${s.label.trim()}: ${s.value.trim()}` : ''))
    .filter(Boolean)
    .join(', ')

  return {
    partType: obj<{ name?: string | null }>(product.partType)?.name ?? '',
    name: product.name ?? '',
    car: carLabel(model),
    position: positionDisplay(product.position as Position | null | undefined, locale),
    alsoFits,
    specs,
    condition: conditionLabel(product.conditionLabel, locale),
    donorYear: donor?.year ? String(donor.year) : '',
    donorMileage: donor?.mileage ? group(donor.mileage) : '',
    oem: product.oem?.find((o) => o?.number)?.number?.trim() ?? '',
    sku: product.sku,
    warranty: warrantyPhrase(product.warrantyDays, locale),
    city: pickup?.name ?? opts.defaultCity ?? '',
    shipTime: opts.cutoffHour != null ? `${opts.cutoffHour}:00` : '',
  }
}

export type AutoDescSeo = Partial<Record<AutoDescKey, string | null>> | null | undefined

/** Pick the editable template → code default. */
function pickTemplate(sold: boolean, seo: AutoDescSeo): string {
  const key: AutoDescKey = sold ? 'productAutoDescriptionSold' : 'productAutoDescription'
  return seo?.[key]?.trim() || AUTO_DESC_DEFAULTS[key]
}

/**
 * The «Опис» paragraph for a product. Uses the sold template when sold, else the
 * in-stock one. Returns '' only if the template renders nothing (never for a
 * normal part — `{partType}`/`{sku}` always resolve).
 */
export function productAutoDescription(
  seo: AutoDescSeo,
  product: Product,
  opts: { sold: boolean; locale: Locale; cutoffHour?: number | null; defaultCity?: string | null },
): string {
  const vars = buildProductAutoDescVars(product, {
    locale: opts.locale,
    cutoffHour: opts.cutoffHour,
    defaultCity: opts.defaultCity,
  })
  return renderAutoDescription(pickTemplate(opts.sold, seo), vars)
}
