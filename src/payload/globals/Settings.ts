import type { GlobalConfig } from 'payload'

import { normalizeGtmId, validateGtmId } from '@/lib/gtm/id'

import { anyone, isAdmin } from '../access'

/**
 * Site settings (DEV_CONTEXT §4): phones, email, messengers, socials, Prom
 * rating, marketplace links, minimum order, dispatch cutoff, the `delivery`
 * group (product-page «Доставка»/«Приймаємо» copy, incl. payment terms), ФОП
 * details, GTM container ID (polish 2), season, KeyCRM base URL. Text conditions are localized; the header,
 * footer and "Контакти" read from here.
 */
export const Settings: GlobalConfig = {
  slug: 'settings',
  label: 'Налаштування',
  access: { read: anyone, update: isAdmin },
  admin: { group: 'Система' },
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
              fields: [{ name: 'number', type: 'text', required: true, label: 'Номер' }],
            },
            { name: 'email', type: 'email', label: 'Email' },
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
                  'Текст у темній смузі шапки, напр. «Відправляємо в день замовлення». Порожньо — підставиться типовий (uk).',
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
                  'Перемикач UA/RU у шапці та мобільному меню. Вимкнено — перемикача немає, а російська версія закрита від індексації: сторінки /ru відкриваються, але з noindex, без hreflang і без /ru у карті сайту. Увімкнено — /ru індексується.',
              },
            },
            {
              name: 'socials',
              type: 'group',
              label: 'Соцмережі',
              fields: [
                { name: 'telegram', type: 'text', label: 'Telegram' },
                { name: 'viber', type: 'text', label: 'Viber' },
                { name: 'tiktok', type: 'text', label: 'TikTok' },
                { name: 'instagram', type: 'text', label: 'Instagram' },
                { name: 'facebook', type: 'text', label: 'Facebook' },
              ],
            },
          ],
        },
        {
          label: 'Маркетплейси',
          fields: [
            {
              type: 'row',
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
                { name: 'avtopro', type: 'text', label: 'avto.pro' },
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
                  label: 'Приймаємо — плашка «гарантія» (шаблон, {days} = дні гарантії товару)',
                  admin: {
                    description:
                      'Напр. «Гарантія {days} днів». Текст після {days} виділяється жирним, як в експорті. Плашка ховається, якщо у товара warrantyDays = 0.',
                  },
                },
                {
                  name: 'acceptReturnNote',
                  type: 'text',
                  localized: true,
                  label: 'Приймаємо — плашка «обмін/повернення»',
                  admin: {
                    description: 'Частина до першої коми виділяється жирним, як в експорті.',
                  },
                },
              ],
            },
            {
              name: 'payment',
              type: 'group',
              label: 'Оплата (чекаут)',
              admin: { description: 'Які способи оплати пропонувати в чекауті (prompt §Б).' },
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
                      'Скільки діє посилання на оплату (STAGE_MONOPAY, рішення власника — 3 год). Після закінчення: резерв знімається, деталь повертається в продаж, замовлення отримує статус «не оплачено», менеджеру йде лист.',
                  },
                },
                {
                  name: 'prepayment',
                  type: 'group',
                  label: 'Передплата (габаритні)',
                  admin: {
                    description:
                      'Лише показ умови — логіка розрахунку не вводиться (DEV_CONTEXT §5, питання клієнту №1).',
                  },
                  fields: [
                    {
                      name: 'enabled',
                      type: 'checkbox',
                      defaultValue: false,
                      label: 'Пропонувати часткову передплату',
                    },
                    {
                      name: 'amount',
                      type: 'number',
                      label: 'Сума передплати, ₴',
                      admin: { description: 'Орієнтир 200 ₴. Показується, логіка не рахується.' },
                    },
                    {
                      name: 'conditionText',
                      type: 'textarea',
                      localized: true,
                      label: 'Текст умови передплати',
                      admin: {
                        description:
                          'Нейтральне формулювання (PROJECT_CONTEXT §1): «Для габаритних — передплата після підтвердження».',
                      },
                    },
                  ],
                },
              ],
            },
            {
              name: 'notifyEmail',
              type: 'email',
              label: 'Email для сповіщень про нові замовлення і заявки',
              admin: {
                description:
                  'Куди надсилати листи менеджеру: про нові замовлення і нові заявки з форм. Порожньо — листи пишуться в лог.',
              },
            },
            {
              name: 'keycrmBaseUrl',
              type: 'text',
              label: 'KeyCRM base URL (для посилань на замовлення)',
            },
            {
              name: 'quickView',
              type: 'group',
              label: 'Швидкий перегляд (модалка товару)',
              fields: [
                {
                  name: 'services',
                  type: 'textarea',
                  localized: true,
                  label: 'Сервіс-список — по рядку на пункт (відправка · повернення · оплата)',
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
              label: 'ID контейнера GTM',
              admin: {
                placeholder: 'GTM-XXXXXXX',
                description:
                  'Google Tag Manager. GA4 і піксель Meta налаштовуються лише всередині контейнера. Порожньо — на сайт нічого не завантажується.',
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
