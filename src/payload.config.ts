import path from 'path'
import { fileURLToPath } from 'url'

import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { uk } from '@payloadcms/translations/languages/uk'
import { buildConfig, type CollectionConfig } from 'payload'
import sharp from 'sharp'

import {
  afterWriteRevalidate,
  globalRevalidate,
  mediaRevalidate,
  pageTag,
  productTag,
  TAG,
} from './lib/data/revalidate'

import { Banners } from './payload/collections/Banners'
import { Brands } from './payload/collections/Brands'
import { Categories } from './payload/collections/Categories'
import { Donors } from './payload/collections/Donors'
import { ImportBatches } from './payload/collections/ImportBatches'
import { ImportPhotos } from './payload/collections/ImportPhotos'
import { ImportRows } from './payload/collections/ImportRows'
import { ImportUploads } from './payload/collections/ImportUploads'
import { KeycrmChecks } from './payload/collections/KeycrmChecks'
import { KeycrmFileExports } from './payload/collections/KeycrmFileExports'
import { KeycrmTransfers } from './payload/collections/KeycrmTransfers'
import { Leads } from './payload/collections/Leads'
import { LeadPhotos } from './payload/collections/LeadPhotos'
import { Media } from './payload/collections/Media'
import { Models } from './payload/collections/Models'
import { Orders } from './payload/collections/Orders'
import { Pages } from './payload/collections/Pages'
import { PartTypes } from './payload/collections/PartTypes'
import { PickupPoints } from './payload/collections/PickupPoints'
import { PricePushes } from './payload/collections/PricePushes'
import { Products } from './payload/collections/Products'
import { Reviews } from './payload/collections/Reviews'
import { RuDictionary } from './payload/collections/RuDictionary'
import { SearchSynonyms } from './payload/collections/SearchSynonyms'
import { ShippingCache } from './payload/collections/ShippingCache'
import { TelegramMessages } from './payload/collections/TelegramMessages'
import { Users } from './payload/collections/Users'
import { Vacancies } from './payload/collections/Vacancies'
import { Feeds } from './payload/globals/Feeds'
import { PricePause } from './payload/globals/PricePause'
import { Seo } from './payload/globals/Seo'
import { Settings } from './payload/globals/Settings'
import { VacanciesPage } from './payload/globals/VacanciesPage'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

/** Append cache-revalidation hooks without clobbering a collection's own hooks. */
function withRevalidate(
  col: CollectionConfig,
  base: string,
  perDoc?: (doc: Record<string, unknown> & { slug?: string }) => string[],
): CollectionConfig {
  const { afterChange, afterDelete } = afterWriteRevalidate(base, perDoc)
  return {
    ...col,
    hooks: {
      ...col.hooks,
      afterChange: [...(col.hooks?.afterChange ?? []), afterChange],
      afterDelete: [...(col.hooks?.afterDelete ?? []), afterDelete],
    },
  }
}

export default buildConfig({
  admin: {
    user: Users.slug,
    // Ukrainian date format in lists and fields (STAGE_ADMIN_SIMPLE, owner 18.12).
    dateFormat: 'dd.MM.yyyy HH:mm',
    importMap: {
      baseDir: path.resolve(dirname),
    },
    components: {
      beforeDashboard: ['/payload/components/BeforeDashboard#default'],
      // «Аналітика» and «Імпорт товарів» cards under the collection cards (14.12).
      afterDashboard: ['/payload/components/DashboardLinks#default'],
      // «Аналітика» (stage 7): menu item + the page at /admin/analytics.
      afterNavLinks: [
        '/payload/components/analytics/AnalyticsNavLink#AnalyticsNavLink',
        // «Імпорт товарів» (batch 26): the page at /admin/product-import.
        '/payload/components/product-import/ImportNavLink#ImportNavLink',
      ],
      views: {
        productImport: {
          Component: '/payload/components/product-import/ImportView#ImportView',
          path: '/product-import',
          meta: { title: 'Імпорт товарів' },
        },
        analytics: {
          Component: '/payload/components/analytics/AnalyticsView#AnalyticsView',
          path: '/analytics',
          meta: { title: 'Аналітика' },
        },
      },
    },
  },
  // Order = menu order (STAGE_ADMIN_SIMPLE): a group appears where its first
  // collection is — daily work first, then content, reference lists, service.
  collections: [
    // Щоденне
    Orders,
    Leads,
    withRevalidate(Products, TAG.products, (doc) => (doc.slug ? [productTag(doc.slug)] : [])),
    withRevalidate(Reviews, TAG.reviews),
    // Контент
    withRevalidate(Pages, TAG.pages, (doc) => (doc.slug ? [pageTag(doc.slug)] : [])),
    withRevalidate(Banners, TAG.banners),
    withRevalidate(Vacancies, TAG.vacancies),
    // Edit of an existing photo → drop the caches that embed media (STAGE_SPEED_20).
    {
      ...Media,
      hooks: {
        ...Media.hooks,
        afterChange: [...(Media.hooks?.afterChange ?? []), mediaRevalidate],
      },
    },
    // Довідники
    withRevalidate(Brands, TAG.brands),
    withRevalidate(Models, TAG.models),
    withRevalidate(Categories, TAG.categories),
    withRevalidate(PartTypes, TAG.partTypes),
    withRevalidate(Donors, TAG.donors),
    withRevalidate(SearchSynonyms, TAG.searchSynonyms),
    // «Словник перекладу» (STAGE_RU_1): not read by the storefront — the ru-auto
    // job writes the products and resets the cache itself.
    RuDictionary,
    withRevalidate(PickupPoints, TAG.pickupPoints),
    // Службове
    // Prom price queue and log (Р92, STAGE_PRICE_SYNC_1) — staff-only, not cached.
    PricePushes,
    TelegramMessages,
    Users,
    LeadPhotos,
    // «Імпорт товарів» (batch 26): service tables, the UI is /admin/product-import.
    ImportBatches,
    ImportUploads,
    ImportRows,
    ImportPhotos,
    // KeyCRM path Б and transfers (batch 26.4): service tables.
    KeycrmChecks,
    KeycrmFileExports,
    KeycrmTransfers,
    ShippingCache,
  ],
  globals: [
    {
      ...Settings,
      hooks: {
        ...Settings.hooks,
        afterChange: [
          ...(Settings.hooks?.afterChange ?? []),
          // A pubkey-only write (monoPay signing key, server-side) must not reset
          // the page cache (owner decision, STAGE_MONOPAY).
          globalRevalidate(TAG.settings, ['monopayWebhookPubKey', 'monopayPubKeyFetchedAt']),
        ],
      },
    },
    {
      ...Seo,
      hooks: {
        ...Seo.hooks,
        afterChange: [...(Seo.hooks?.afterChange ?? []), globalRevalidate(TAG.seo)],
      },
    },
    {
      ...VacanciesPage,
      hooks: {
        ...VacanciesPage.hooks,
        afterChange: [
          ...(VacanciesPage.hooks?.afterChange ?? []),
          globalRevalidate(TAG.vacanciesPage),
        ],
      },
    },
    // Staff-only feed settings (STAGE_FEEDS_1): not read by the storefront, so no
    // revalidation hook.
    Feeds,
    // «Ціни з KeyCRM» — a paused round of prices waiting for confirmation (Р92).
    // Staff-only, not read by the storefront: no revalidation hook.
    PricePause,
  ],
  // Content localization — fields are localized starting in stage 2.
  localization: {
    locales: [
      { label: 'Українська', code: 'uk' },
      { label: 'Русский', code: 'ru' },
    ],
    defaultLocale: 'uk',
    fallback: true,
  },
  // Admin UI language — Ukrainian, per DEV_CONTEXT §5. Only `uk` is supported:
  // without `supportedLanguages` Payload ships English alone and `fallbackLanguage`
  // had nothing to fall back to (STAGE_ADMIN_SIMPLE, owner 18.12).
  i18n: {
    supportedLanguages: { uk },
    fallbackLanguage: 'uk',
  },
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URL || '',
    },
    migrationDir: path.resolve(dirname, 'migrations'),
    // Schema changes go through migrations only — in dev too. Without this,
    // `next dev` silently pushes the current model into the dev DB (dev-push),
    // so a missing migration "works" locally but the column is absent in
    // CI/Docker/prod (clean DB, migrations only). With push off, a model change
    // without a migration surfaces as a clear runtime "column does not exist"
    // error instead of a silent DB edit. Create migrations with
    // `pnpm payload migrate:create <name>` (see README) and apply with
    // `pnpm db:migrate`. `pnpm check:migrations` guards against drift.
    push: false,
  }),
  sharp,
  // Create the first admin from env on an empty database. Idempotent: only
  // runs when no users exist yet, so repeated boots are safe.
  onInit: async (payload) => {
    const email = process.env.PAYLOAD_ADMIN_EMAIL
    const password = process.env.PAYLOAD_ADMIN_PASSWORD
    if (!email || !password) return

    const existing = await payload.find({ collection: 'users', limit: 1, depth: 0 })
    if (existing.totalDocs > 0) return

    await payload.create({
      collection: 'users',
      data: { email, password, role: 'admin', name: 'Administrator' },
    })
    payload.logger.info(`Created first admin user from env: ${email}`)
  },
  plugins: [],
})
