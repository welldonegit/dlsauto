import type { GlobalConfig } from 'payload'

import { normalizeGtmId, validateGtmId } from '@/lib/gtm/id'

import { anyone, isAdmin } from '../access'
import { GROUP } from '../groups'

/**
 * Site settings (DEV_CONTEXT §4): phones, email, messengers, socials, Prom
 * rating, marketplace links, minimum order, dispatch cutoff, the `delivery`
 * group (product-page «Доставка»/«Приймаємо» copy, incl. payment terms), ФОП
 * details, GTM container ID (polish 2), season, KeyCRM base URL. Text conditions are localized; the header,
 * footer and "Контакти" read from here.
 */
/**
 * «Сума передплати, ₴» is required while «Пропонувати часткову передплату» is on
 * (owner 19.12): without an amount the site offers no prepayment at all
 * (`prepaymentOffer`), so an «on» switch with an empty sum would silently do
 * nothing. A field check, not `required` — the schema stays as it is.
 */
export function prepaymentAmountValidate(
  value: unknown,
  { siblingData }: { siblingData?: unknown },
): true | string {
  const enabled = Boolean((siblingData as { enabled?: unknown } | undefined)?.enabled)
  if (value === null || value === undefined || value === '') {
    return enabled ? 'Вкажіть суму передплати — без неї передплата на сайті не показується.' : true
  }
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 'Сума передплати має бути більшою за 0.'
  return true
}

export const Settings: GlobalConfig = {
  slug: 'settings',
  label: 'Налаштування',
  access: { read: anyone, update: isAdmin },
  admin: { group: GROUP.content },
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Контакти',
          fields: [
            {
              name: 'phones',
              type: 'array',
              label: 'Телефони',
              labels: { singular: 'Телефон', plural: 'Телефони' },
              fields: [{ name: 'number', type: 'text', required: true, label: 'Номер' }],
              // Every reader takes phones[0] (audit 18.12).
              admin: { description: 'На сайті показується лише перший номер.' },
            },
            { name: 'email', type: 'email', label: 'Електронна пошта' },
            {
              name: 'messengers',
              type: 'group',
              label: 'Месенджери',
              fields: [
                { name: 'telegram', type: 'text', label: 'Telegram (посилання)' },
                { name: 'viber', type: 'text', label: 'Viber (посилання)' },
              ],
            },
            {
              name: 'channelNotes',
              type: 'group',
              label: 'Підписи каналів (сторінка «Контакти»)',
              admin: {
                description:
                  'Короткий опис під кожним каналом. Порожньо — підставиться типовий текст.',
              },
              fields: [
                { name: 'telegram', type: 'textarea', localized: true, label: 'Telegram — підпис' },
                { name: 'viber', type: 'textarea', localized: true, label: 'Viber — підпис' },
                { name: 'phone', type: 'textarea', localized: true, label: 'Телефон — підпис' },
              ],
            },
            {
              name: 'headerNote',
              type: 'text',
              localized: true,
              label: 'Напис у шапці (тонка смуга)',
              admin: {
                description:
                  'Текст у темній смузі вгорі сайту, наприклад «Відправляємо в день замовлення». Порожньо — підставиться типовий.',
              },
            },
            {
              // Owner 06.12 (batch 3): the uk/ru switch is hidden until the ru
              // version is ready. Off → no switch in the header strip or the
              // mobile menu. SEO C1 (owner 15.12 №5): it also opens the ru version
              // to indexing — off → /ru pages still work for visitors but carry
              // noindex, no hreflang, no /ru in the sitemap (`ruIndexed`, lib/meta).
              name: 'showLanguageSwitcher',
              type: 'checkbox',
              defaultValue: false,
              label: 'Показувати перемикач мови',
              admin: {
                description:
                  'Перемикач української та російської мови вгорі сайту і в мобільному меню. Вимкнено — перемикача немає, а російська версія прихована від Google: сторінки відкриваються, але в пошук не потрапляють. Увімкніть, коли російська версія готова.',
              },
            },
            {
              name: 'socials',
              type: 'group',
              label: 'Соцмережі',
              fields: [
                { name: 'telegram', type: 'text', label: 'Telegram' },
                // Viber on the site comes from «Месенджери» (Footer) — hidden.
                { name: 'viber', type: 'text', label: 'Viber', admin: { hidden: true } },
                { name: 'tiktok', type: 'text', label: 'TikTok' },
                // Only schema.org `sameAs` (lib/seo/jsonld.ts) — no icon on the site.
                {
                  name: 'instagram',
                  type: 'text',
                  label: 'Instagram',
                  admin: {
                    description: 'На сайті не показується — для Google (розмітка schema.org).',
                  },
                },
                {
                  name: 'facebook',
                  type: 'text',
                  label: 'Facebook',
                  admin: {
                    description: 'На сайті не показується — для Google (розмітка schema.org).',
                  },
                },
              ],
            },
          ],
        },
        {
          label: 'Маркетплейси',
          fields: [
            {
              // Nothing on the site reads the Prom rating (audit 18.12) — hidden.
              type: 'row',
              admin: { hidden: true },
              fields: [
                { name: 'promRating', type: 'number', min: 0, max: 5, label: 'Рейтинг на Prom' },
                { name: 'promReviewsCount', type: 'number', label: 'К-сть відгуків на Prom' },
              ],
            },
            {
              name: 'marketplaces',
              type: 'group',
              label: 'Посилання',
              fields: [
                { name: 'prom', type: 'text', label: 'Prom.ua' },
                // Not shown on the site (Footer) — hidden.
                { name: 'avtopro', type: 'text', label: 'avto.pro', admin: { hidden: true } },
                { name: 'olx', type: 'text', label: 'OLX' },
              ],
            },
          ],
        },
        {
          label: 'Замовлення',
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'minOrder',
                  type: 'number',
                  defaultValue: 500,
                  label: 'Мінімальне замовлення, ₴',
                },
                {
                  name: 'dispatchCutoffHour',
                  type: 'number',
                  defaultValue: 15,
                  min: 0,
                  max: 23,
                  label: 'Відправка в день замовлення до (год)',
                },
              ],
            },
            {
              name: 'delivery',
              type: 'group',
              label: 'Доставка / Приймаємо (сторінка товару)',
              admin: { description: 'Тексти секцій «Доставка» і «Приймаємо» на сторінці товару.' },
              fields: [
                {
                  name: 'novaPoshtaNote',
                  type: 'text',
                  localized: true,
                  label: 'Нова пошта — рядок',
                },
                { name: 'deliveryNote', type: 'text', localized: true, label: 'Delivery — рядок' },
                {
                  name: 'tariffNote',
                  type: 'text',
                  localized: true,
                  label: 'Приписка про тариф перевізника',
                },
                {
                  name: 'pickupNote',
                  type: 'text',
                  localized: true,
                  label: 'Самовивіз — рядок (коли нема пункту видачі)',
                },
                {
                  name: 'paymentNote',
                  type: 'text',
                  localized: true,
                  // ProductDelivery never renders it (audit 18.12) — hidden.
                  admin: { hidden: true },
                  label:
                    'Приймаємо — приписка (умови оплати, напр. «Картка онлайн або готівка при самовивозі»)',
                },
                {
                  name: 'acceptCashNote',
                  type: 'text',
                  localized: true,
                  label: 'Приймаємо — плашка «готівка»',
                },
                {
                  name: 'acceptCashlessNote',
                  type: 'text',
                  localized: true,
                  label: 'Приймаємо — плашка «безготівковий»',
                },
                {
                  name: 'acceptWarrantyTemplate',
                  type: 'text',
                  localized: true,
                  label: 'Приймаємо — плашка «гарантія»',
                  admin: {
                    description:
                      'Напишіть {days} там, де має стояти кількість днів гарантії, наприклад «Гарантія {days} днів». Текст після {days} буде жирним. Якщо в товару гарантія 0 днів — плашки немає.',
                  },
                },
                {
                  name: 'acceptReturnNote',
                  type: 'text',
                  localized: true,
                  label: 'Приймаємо — плашка «обмін/повернення»',
                  admin: {
                    description: 'Текст до першої коми буде жирним.',
                  },
                },
              ],
            },
            {
              name: 'payment',
              type: 'group',
              label: 'Оплата (оформлення замовлення)',
              admin: {
                description:
                  'Які способи оплати пропонувати покупцю під час оформлення замовлення.',
              },
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'cardOnline',
                      type: 'checkbox',
                      defaultValue: true,
                      label: 'Карткою онлайн (monoPay)',
                    },
                    {
                      name: 'cashOnDelivery',
                      type: 'checkbox',
                      defaultValue: true,
                      label: 'При отриманні / готівкою',
                    },
                  ],
                },
                {
                  name: 'invoiceValidityHours',
                  type: 'number',
                  defaultValue: 3,
                  min: 1,
                  label: 'Термін дії рахунку monoPay, годин',
                  admin: {
                    description:
                      // STAGE_MONOPAY, owner decision: 3 hours.
                      'Скільки годин діє посилання на оплату. Якщо покупець не оплатив вчасно: бронь знімається, деталь повертається в продаж, замовлення отримує статус «не оплачено».',
                  },
                },
                {
                  name: 'prepayment',
                  type: 'group',
                  label: 'Передплата (габаритні)',
                  admin: {
                    description:
                      // DEV_CONTEXT §5, client question №1: the condition is shown only.
                      'Сайт лише показує покупцю цю умову — суму передплати він не рахує й не списує.',
                  },
                  fields: [
                    {
                      name: 'enabled',
                      type: 'checkbox',
                      defaultValue: false,
                      label: 'Пропонувати часткову передплату',
                      // Owner 19.12: the prepayment line and method exist only with
                      // this on and an amount set (prepaymentOffer, lib/rules/bulky).
                      admin: {
                        description:
                          'Увімкнено — на сторінці габаритного товару й в оформленні замовлення є передплата на суму нижче. Вимкнено — передплати немає ніде.',
                      },
                    },
                    {
                      name: 'amount',
                      type: 'number',
                      label: 'Сума передплати, ₴',
                      admin: { description: 'Наприклад, 200 ₴. Лише показується покупцю.' },
                      validate: prepaymentAmountValidate,
                    },
                    {
                      name: 'conditionText',
                      type: 'textarea',
                      localized: true,
                      label: 'Текст умови передплати',
                      admin: {
                        description:
                          // PROJECT_CONTEXT §1: neutral wording.
                          'Наприклад: «Для габаритних — передплата після підтвердження».',
                      },
                    },
                  ],
                },
              ],
            },
            {
              name: 'notifyEmail',
              type: 'email',
              label: 'Пошта для листів про нові замовлення і заявки',
              admin: {
                // Resend is not set on prod (owner 19.12): notifications go to Telegram only.
                description: 'Зараз листи не надсилаються — повідомлення йдуть у Telegram-чат.',
              },
            },
            {
              name: 'keycrmBaseUrl',
              type: 'text',
              label: 'Адреса вашого KeyCRM (для посилань на замовлення)',
              // Nothing reads it (audit 18.12) — hidden.
              admin: { hidden: true, description: 'Можна не заповнювати.' },
            },
            {
              name: 'quickView',
              type: 'group',
              label: 'Швидкий перегляд (вікно товару в каталозі)',
              fields: [
                {
                  name: 'services',
                  type: 'textarea',
                  localized: true,
                  label:
                    'Умови сервісу — кожен пункт з нового рядка (відправка · повернення · оплата)',
                },
              ],
            },
          ],
        },
        {
          label: 'ФОП',
          fields: [
            {
              name: 'fop',
              type: 'group',
              label: 'Реквізити ФОП',
              fields: [
                { name: 'name', type: 'text', label: 'Назва / ПІБ' },
                { name: 'edrpou', type: 'text', label: 'ЄДРПОУ / ІПН' },
                { name: 'address', type: 'text', label: 'Адреса' },
              ],
            },
          ],
        },
        {
          // GTM only (owner 18.12): GA4 and the Meta pixel are set up inside the
          // container — no separate IDs here (double counting). Empty → nothing loads.
          label: 'Аналітика',
          fields: [
            {
              name: 'gtmId',
              type: 'text',
              label: 'Код Google Tag Manager',
              admin: {
                placeholder: 'GTM-XXXXXXX',
                description:
                  'Код вигляду GTM-XXXXXXX з Google Tag Manager. Google Analytics і піксель Meta налаштовуються там, а не тут. Порожньо — аналітика на сайті вимкнена.',
              },
              validate: (value: unknown) => validateGtmId(value),
              hooks: {
                beforeChange: [({ value }) => normalizeGtmId(value) ?? ''],
              },
            },
          ],
        },
        {
          label: 'Сезон',
          fields: [
            {
              name: 'season',
              type: 'group',
              label: 'Святковий режим',
              fields: [
                {
                  name: 'current',
                  type: 'select',
                  defaultValue: 'none',
                  label: 'Активний сезон',
                  options: [
                    { label: 'Немає', value: 'none' },
                    { label: 'Геловін', value: 'halloween' },
                    { label: 'Новий рік', value: 'new_year' },
                    { label: 'Великдень', value: 'easter' },
                  ],
                },
                {
                  name: 'manualOverride',
                  type: 'checkbox',
                  defaultValue: false,
                  label: 'Перемкнути вручну (ігнорувати дати)',
                },
                {
                  type: 'row',
                  fields: [
                    { name: 'dateFrom', type: 'date', label: 'Початок' },
                    { name: 'dateTo', type: 'date', label: 'Кінець' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    // monoPay webhook signing key (STAGE_MONOPAY, owner decision). Stored here so
    // the worker/webhook can read it without a network call, but kept out of the
    // admin UI and out of the data sent to the frontend: `access.read` is false
    // (REST/GraphQL never return it) and `getSettings` strips both keys before
    // handing settings to pages. Written only by the integration when a signature
    // fails to verify (at most once / 10 min) — that write must NOT bust the page
    // cache (the settings revalidate hook ignores a diff limited to these fields).
    {
      name: 'monopayWebhookPubKey',
      type: 'text',
      label: 'monoPay public key (base64 PEM)',
      access: { read: () => false },
      admin: { hidden: true, readOnly: true, disableListColumn: true },
    },
    {
      name: 'monopayPubKeyFetchedAt',
      type: 'date',
      label: 'monoPay public key — коли отримано',
      access: { read: () => false },
      admin: { hidden: true, readOnly: true, disableListColumn: true },
    },
  ],
}
