# DLSAuto

Интернет-магазин вживаних автозапчастин (Next.js + Payload CMS). Источник правды
по разработке — [`docs/DEV_CONTEXT.md`](docs/DEV_CONTEXT.md), по продукту/дизайну —
[`docs/PROJECT_CONTEXT.md`](docs/PROJECT_CONTEXT.md),
[`docs/DESIGN_RULES.md`](docs/DESIGN_RULES.md). Правила для Claude Code — `CLAUDE.md`.

Статусы этапов и даты — в [`docs/ROADMAP.md`](docs/ROADMAP.md) (единственный источник).
Сделаны этапы 0–3b (фундамент, дизайн-система, статические страницы, главная), на перевірці —
3c (каталог/товар), 4 (поиск), импорт Prom, 5 (корзина/чекаут/заказ). Впереди — KeyCRM/воркер (6)
и далее.

## Стек (зафиксированные версии)

| Слой            | Версия                                     |
| --------------- | ------------------------------------------ |
| Node            | 22.24.0 (`>=22.24.0`)                      |
| Package manager | pnpm 10.11.0                               |
| Next.js         | 16.4.6 (App Router, standalone)            |
| React           | 19.3.1                                     |
| Payload CMS     | 3.97.0 (адаптер `@payloadcms/db-postgres`) |
| PostgreSQL      | 16 (расширения `pg_trgm`, `unaccent`)      |
| Tailwind        | 4.3.3 (через PostCSS)                      |
| TypeScript      | 5.9.3 (strict)                             |

Полный список зависимостей и причины — в конце файла.

## Локальный запуск

Требуется Node 22.24.0+ (22.x), pnpm 10+, Docker (для Postgres).

```bash
git clone <repo> && cd dlsauto
cp .env.example .env            # заполнить PAYLOAD_SECRET и, при желании, админа
docker compose up -d            # поднимает Postgres 16 с pg_trgm + unaccent
pnpm install
pnpm dev                        # http://localhost:3000, админка /admin
```

- Сайт: `http://localhost:3000` (uk, без префикса) и `http://localhost:3000/ru`.
- Админка Payload: `http://localhost:3000/admin`. Первый админ создаётся из
  `PAYLOAD_ADMIN_EMAIL` / `PAYLOAD_ADMIN_PASSWORD` при первом запуске на пустой БД
  (если переменные не заданы — создайте админа через форму регистрации в `/admin`).
- Health: `http://localhost:3000/api/health` → JSON `{ status, version, db, timestamp }`.

Postgres-расширения создаются init-скриптом `docker/postgres/initdb/01-extensions.sql`
**только при первой инициализации пустого тома**. Если том уже существовал — примените
скрипт вручную или пересоздайте том (`docker compose down -v`).

Медиа (аплоады) локально храните **вне дерева репозитория** — задайте в `.env`
`MEDIA_DIR=/home/node/dls-media` (именованный том `dls-media`, объявлен в
`.devcontainer/devcontainer.json`, переживает пересборку контейнера). Если оставить
дефолт `./data/media`, `next build` на Turbopack сканирует все файлы аплоадов и падает
по памяти (OOM) в devcontainer. На сервере/в CI медиа при сборке нет, там дефолт/прод-путь.

## Прод-сборка локально

`pnpm start` (`next start`) с `output: standalone` **не работает** — запускать нужно
`node .next/standalone/server.js`. Standalone-образ не копирует `.next/static` и `public`
автоматически — их кладём рядом с `server.js`. Сервер в контейнере/standalone **обязан**
слушать dual-stack (`HOSTNAME=::`): middleware-rewrite `/`→`/uk` идёт через self-proxy на
`localhost`, который резолвится в `::1` раньше IPv4 — без dual-stack uk-страницы отдают 500
(ECONNRESET→30 с). Нужен поднятый Postgres (сборка идёт без БД, но рантайм читает данные).

```bash
docker compose up -d                                   # Postgres
pnpm db:migrate                                        # миграции (идемпотентно)
pnpm db:seed                                           # справочники/страницы/настройки (без товаров)
pnpm db:seed:demo                                      # + демо-товары для локалки (или pnpm import:prom --write)
pnpm renumber:sku --write                              # артикулы по модели <префикс>-NNNN (SKU_PREFIXES.md); без --write — dry-run
pnpm build                                             # прод-сборка (БД на билде не нужна)
cp -r .next/static .next/standalone/.next/static       # ассеты рядом с server.js
cp -r public .next/standalone/public
HOSTNAME=:: PORT=3000 node .next/standalone/server.js  # http://localhost:3000 (+ /ru)
```

Нужные переменные окружения — из `.env` (`DATABASE_URL`, `PAYLOAD_SECRET`, при первом запуске
`PAYLOAD_ADMIN_EMAIL`/`PAYLOAD_ADMIN_PASSWORD`). Lighthouse и сверку вёрстки гонять по этой
сборке, не по `pnpm dev`. После `pnpm db:seed` dev-страница не отражает новые данные без чистки
`.next` (см. грабли CLAUDE.md), прод-сборка берёт данные при первом запросе.

Проверка, что сид-товары проходят валидацию формы (как в админке) — `pnpm check:seed`
(нужен поднятый Postgres; не входит в `pnpm test`, т.к. CI без БД).

## Скрипты

| Команда                                        | Действие                                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev` / `pnpm devsafe`                    | дев-сервер (devsafe — с очисткой `.next`)                                                                                                         |
| `pnpm build` / `pnpm start`                    | продовая сборка / запуск                                                                                                                          |
| `pnpm lint` / `pnpm lint:fix`                  | ESLint                                                                                                                                            |
| `pnpm typecheck`                               | `tsc --noEmit`                                                                                                                                    |
| `pnpm format` / `pnpm format:check`            | Prettier                                                                                                                                          |
| `pnpm test` / `pnpm test:watch`                | Vitest                                                                                                                                            |
| `pnpm quality`                                 | **полный прогон как в CI**: generate:types + lint + typecheck + test + tokens:check + check:literals + check:container + check:migrations + build |
| `pnpm tokens` / `pnpm tokens:check`            | генерация / проверка `docs/DESIGN_TOKENS.md` из `globals.css`                                                                                     |
| `pnpm check:literals` / `pnpm check:container` | гварды: нет сырых px/hex в `src/components` / ширина страницы только через `<Container>`                                                          |
| `pnpm check:migrations`                        | гвард: модель в коде не опережает миграции (нет несгенерированной миграции; без БД, в CI)                                                         |
| `pnpm check:revalidation`                      | интеграция: правка в админке видна с первого запроса (нужен БД + прод-сборка; вне CI)                                                             |
| `pnpm audit:design` / `pnpm design:compare`    | аудит значений экспорта / сверка вёрстки со скриншотами (этапы 1, 3a)                                                                             |
| `pnpm generate:types`                          | перегенерировать `src/payload-types.ts`                                                                                                           |
| `pnpm generate:importmap`                      | перегенерировать import-map админки                                                                                                               |
| `pnpm db:migrate`                              | миграции Payload                                                                                                                                  |
| `pnpm db:seed`                                 | справочники, страницы, настройки (**без товаров**) — безопасно на любом сервере, идемпотентно                                                     |
| `pnpm db:seed:demo`                            | то же + демо-товары `DLS-3C-…` (доноры, отзывы) — **только для разработки/тестов**                                                                |
| `pnpm import:prom`                             | разовый импорт Prom — **пробный прогон** (отчёт, без БД и фото)                                                                                   |
| `pnpm import:prom --write`                     | импорт Prom — запись в БД и загрузка фото (идемпотентно)                                                                                          |
| `pnpm renumber:sku` / `--write`                | артикулы по модели `<префикс>-NNNN` (`FR06-0001`, SKU_PREFIXES.md); без `--write` — dry-run; идемпотентно, старый артикул → `previousSkus` (308)  |
| `pnpm resync:slug` / `--write`                 | пересобрать slug товаров из названия (без старого кода в хвосте, 02.12); без `--write` — dry-run; идемпотентно, URL резолвится по sku в хвосте    |
| `pnpm check:seed`                              | сид-товары проходят валидацию формы (нужен БД)                                                                                                    |
| `pnpm worker` / `pnpm worker:dev`              | фоновый воркер (healthcheck + пустой планировщик)                                                                                                 |

### Изменение модели данных (только через миграции)

Структура БД меняется **только миграциями — в dev тоже**. Автоподгон схемы
(dev-push) в адаптере выключен (`push: false` в `src/payload.config.ts`), поэтому
`next dev` больше не правит базу молча. Правило: **каждое изменение `src/payload/**`
(поле, коллекция, глобал) — с миграцией в том же коммите**.

```bash
# 1. поменяли модель в src/payload/**
pnpm payload migrate:create <name>   # сгенерит SQL-дифф от снапшота последней миграции
pnpm db:migrate                      # применить (идемпотентно); на пустой БД гонит всю цепочку
```

- `migrate:create` работает **без БД** (диффит код против `.json`-снапшота в
  `src/migrations`), поэтому его же использует гвард `pnpm check:migrations` в CI.
- Забыли миграцию → в dev коллекция падает понятной ошибкой
  `column "…" does not exist` (а не тихой правкой БД), а `pnpm quality` краснеет на
  `check:migrations` с готовой командой-подсказкой.
- Миграцию коммитить вместе с правкой модели: `migrate:create` диффит от снапшота
  **последней** миграции — если прошлый коммит забыл миграцию, твой дифф притянет и
  его изменения (смотри UP перед коммитом).

### Наполнение сервера (порядок)

Пустая база → миграции → справочники (без демо) → импорт Prom:

```bash
pnpm db:migrate                 # миграции (идемпотентно)
pnpm db:seed                    # справочники, страницы, настройки (товаров НЕ создаёт)
pnpm import:prom --write        # каталог Prom + фото (идемпотентно, промежуточные правки сохраняются)
pnpm renumber:sku --write       # временные артикулы → <префикс>-NNNN (FR06-0001); переписывает адреса товаров
```

`pnpm db:seed` повторно можно гонять в любой момент: он не трогает импортированные товары
и ручные правки (товаров он не создаёт вовсе). Демо-товары (`pnpm db:seed:demo`) — только
на деве/в тестах.

**Кэш после сида/импорта.** Сид, импорт, перенумерация и разовые фиксы пишут в БД вне Next
(`revalidateTag` там недоступен). Поэтому в конце удачного прогона с записью они сами просят
запущенный web сбросить кэш — `POST /api/internal/revalidate` на `WEB_INTERNAL_URL` (как воркер;
по умолчанию `http://localhost:3000`) — и печатают `web cache dropped …`. Web недоступен →
предупреждение `web cache NOT dropped`, прогон не падает. Тогда:

- **сервер:** повторный Deploy в Dokploy (пересоздаёт web). `docker restart` **не** помогает:
  кэш данных лежит на диске контейнера (`.next/cache/fetch-cache`) и переживает перезапуск;
- **dev:** очистить `.next` (`find .next -mindepth 1 -delete`, см. грабли CLAUDE.md), рестарт.
  Хватает ли запроса к dev-серверу против персистентного кэша Turbopack — не проверено.

Порядок на сервере: `migrate → seed → import → renumber:sku`; перезапуск web не нужен.

### Импорт каталога Prom (разовый, STAGE_IMPORT)

Нужны два файла: выгрузка Prom `docs/products/private/export-products-*.xlsx`
(в `.gitignore`, кладётся на сервер вручную) и разметка
`docs/products/DLSAuto_prom_rozmitka.xlsx` (в репозитории).

```bash
pnpm import:prom            # пробный прогон: отчёт в консоль, без БД и фото;
                            # пишет docs/products/private/prom-sku-map.csv
pnpm import:prom --write    # запись: создаёт товары и качает фото (2–3 параллельно)
```

Запись идемпотентна по `promId`: повторный запуск не дублирует и не затирает
ручные правки — у существующих товаров только докачивает недостающие фото
(докачка после обрыва). Сомнительное (`needsReview`) создаётся скрытым с
причинами; фильтр «На перевірці (імпорт)» в админке. Пути к файлам можно
переопределить аргументами (`… путь/до/export*.xlsx путь/до/*rozmitka.xlsx`).

Флаги: `--skip-photos` (только данные), `--limit=N` (первые N товаров),
`--reset` (удалить импортированные товары с `promId` и залить заново — когда
поменялись правила импорта; ручные товары без `promId` не трогает).

> **`--skip-photos` — только для повторного прогона по уже наполненной базе.** На
> **первом** наполнении (пустая база) он оставит товары без фото (на сайте
> заглушки): импорт ищет готовое фото по записи коллекции `media` (filename в
> базе), а не по файлу на диске, поэтому заранее привезённая папка медиа не
> подхватится, а без флага фото скачаются заново. Первое наполнение — всегда
> `import:prom --write` **без** `--skip-photos` (фото качаются на сервере). Для
> прода из наполненного stage переносят **пару** «дамп базы + папка медиа»
> (`docs/DEPLOY.md §14/§15`), тогда записи `media` уже есть и `--skip-photos` валиден.

> ⚠️ **`--reset` не запускать на рабочей базе** (stage/prod с реальными данными):
> он удаляет все импортированные с Prom товары и ручные правки у них. `--reset` —
> только для локалки или пустой/тестовой базы, когда меняются правила импорта.

### Первый запуск на сервере — памятка (в одном месте)

Собранный образ сам не мигрирует и не наполняет базу — это делается один раз вручную/one-shot-сервисом:

1. **Переменные окружения** (Dokploy env, не `.env`): `DOMAIN`, `SITE_ENV`, `DATABASE_URL`,
   `PAYLOAD_SECRET` (длинный рандом), `PAYLOAD_ADMIN_EMAIL` / `PAYLOAD_ADMIN_PASSWORD` (первый
   админ на пустой БД), `MEDIA_DIR`; интеграции — по мере подключения (`NOVAPOSHTA_API_KEY`, `DELIVERY_API_KEY`,
   `MONOPAY_TOKEN`, `RESEND_API_KEY`/`EMAIL_FROM`, `KEYCRM_ENABLED`/`KEYCRM_API_URL`/`KEYCRM_API_KEY`/`KEYCRM_SOURCE_ID`/`KEYCRM_WAREHOUSE_ID`/`KEYCRM_STOCK_WEBHOOK_SECRET`/`KEYCRM_ORDER_WEBHOOK_SECRET`,
   `PROM_API_TOKEN`, `TELEGRAM_*`). Ключ подписи вебхука monoPay как env **не нужен** — берётся
   автоматически и хранится в БД (`settings`). Актуальный список — `.env.example`.
2. **Порядок наполнения:** `pnpm db:migrate` → `pnpm db:seed` (справочники/страницы/настройки, без
   товаров) → `pnpm import:prom --write` (каталог Prom + фото) → `pnpm renumber:sku --write`
   (временные артикулы → `FR06-0001`) → **рестарт web-контейнера** (сброс кэша данных: сид/импорт
   пишут в обход хуков ревалидации — см. «Наполнение сервера»). Миграции — из **worker-образа**
   (one-shot-сервис `migrate`); в web-образе CLI нет. `db:seed`/`import:prom`/`renumber:sku` тоже
   гоняются из **worker-образа** (в него копируются `scripts/`). Редакционные ассеты и выгрузки,
   которых нет в образе, доставляют в **работающий** worker-контейнер через `docker cp`
   (`mkdir` — под `-u 0`, т.к. `/app` принадлежит root), а не `-v`: `db:seed` — `docs/design-export`,
   `import:prom`/`renumber:sku` — `docs/products`, плюс `PROM_SKU_MAP_OUT=/data/media/...` (пошагово —
   `docs/DEPLOY.md §9`). `pnpm db:seed:demo` — **только** на деве/в тестах.
3. **Рантайм web-образа** слушает dual-stack — обязательно `HOSTNAME=::` (иначе uk-страницы отдают 500,
   см. «Прод-сборка локально»). Сборка идёт **без БД**, но рантайм читает данные — Postgres должен быть поднят.
4. **`--reset` на рабочей базе — нельзя** (см. предупреждение выше).

## Структура

```
src/app            — маршруты Next (App Router)
  (frontend)/[locale]  — публичные страницы (uk без префикса, ru под /ru)
  (payload)            — админка и API Payload (сгенерировано, не править)
  api/health           — health-эндпоинт
src/components     — ui/ (примитивы), blocks/ (составные), layout/
src/lib            — утилиты, бизнес-правила
src/i18n           — конфиг локалей и словари uk/ru
src/integrations   — внешние сервисы (keycrm, prom, novaposhta, delivery, monopay, telegram, email)
src/payload        — collections/, globals/, blocks/
src/worker         — фоновый процесс
scripts/           — скрипты обслуживания
docker/            — init-скрипты Postgres для локалки
deploy/            — server-setup, compose для Dokploy, бэкап, runbook
docs/              — контексты и экспорт дизайна (docs/design-export/, вне сборки)
```

Принцип: дизайн-система раньше страниц (токены → примитивы → составные → `/ui` → страницы).
Экспорт Claude Design в `docs/design-export/` — спецификация, а не исходник; исключён из
tsconfig/eslint/prettier и из Docker-образа.

## i18n

`uk` — по умолчанию без префикса, `ru` — под `/ru`. Выбор языка хранится в cookie
`NEXT_LOCALE`; автоматического редиректа по `Accept-Language` нет (`src/middleware.ts`).
Домен задаётся единственной переменной `DOMAIN` и используется в metadataBase, canonical,
hreflang, sitemap и CSP.

Индексация гейтится одной переменной `SITE_ENV` (Stage 8a §2): только значение `production`
открывает сайт поисковикам (`robots.txt` открыт, карта сайта, без `noindex`). Любое другое
значение или пусто (stage, локалка) закрывает весь сайт — `robots.txt` отдаёт `Disallow: /`,
плюс заголовок `X-Robots-Tag: noindex` на каждой странице. Читается в рантайме (`robots.ts` —
`force-dynamic`, middleware — по запросу), т.к. один образ обслуживает и stage, и прод.
Прод-compose ставит `SITE_ENV=production`, stage — `staging`.

## Деплой

Образы собираются в GitHub Actions и пушатся в GHCR; сервер (Dokploy) только тянет и
запускает — см. [`deploy/README.md`](deploy/README.md).

Одна ветка — `main` (решение владельца 18.12). Один workflow `ci.yml`:

- PR в `main` → job `quality` (`pnpm quality`: lint, typecheck, test, гварды, build).
- push в `main` → `quality` и `images` параллельно; `images` собирает web и worker и
  пушит в GHCR **только** `:<sha>`; после того как зелёные оба, `promote` переставляет
  `:latest` на этот sha без пересборки и дёргает webhook Dokploy, если он задан. Красный
  `quality` не становится `:latest`. Хост `<DOMAIN>`; Deploy в Dokploy — вручную.

Один `Dockerfile` с двумя таргетами: **`web`** (Next standalone) и **`worker`**
(процесс на `tsx`). Выбор в пользу общего Dockerfile с разными таргетами: единый граф
сборки гарантирует одинаковые версии зависимостей для обоих процессов и одну сборку в CI;
таргеты отличаются только содержимым и командой запуска.

Секрет GitHub (необязательный): `DOKPLOY_PROD_WEBHOOK` — без него Deploy кнопкой (GHCR
использует встроенный `GITHUB_TOKEN`).

## Зависимости и причины

**Runtime**

| Пакет                          | Причина                                                                                                                          |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `next`                         | фреймворк (App Router, SSR, standalone-сборка)                                                                                   |
| `react`, `react-dom`           | обязательны для Next 16                                                                                                          |
| `payload`                      | CMS и админка внутри того же приложения                                                                                          |
| `@payloadcms/next`             | интеграция Payload с App Router (admin + REST/GraphQL)                                                                           |
| `@payloadcms/db-postgres`      | адаптер PostgreSQL                                                                                                               |
| `@payloadcms/richtext-lexical` | richText-редактор (описания товаров)                                                                                             |
| `@payloadcms/ui`               | компоненты админки (требуется Payload)                                                                                           |
| `@payloadcms/translations`     | украинский интерфейс админки (`i18n.supportedLanguages: { uk }`); версия строго = `payload` (владелец 18.12, STAGE_ADMIN_SIMPLE) |
| `graphql`                      | peer-зависимость Payload (GraphQL API)                                                                                           |
| `pg`                           | лёгкая проверка БД в `/api/health` и служебные скрипты                                                                           |
| `sharp`                        | обработка изображений (WebP, размеры)                                                                                            |
| `tsx`                          | запуск TS-скриптов и воркера без отдельной сборки                                                                                |
| `cross-env`                    | кроссплатформенные env в npm-скриптах (payload CLI, NODE_OPTIONS)                                                                |
| `fast-xml-parser`              | парсинг YML-выгрузки Prom и XML-частей `.xlsx` (импорт Prom; `.xlsx` читается своим мини-ридером на `zlib`, без SheetJS)         |
| `yauzl`                        | архивы фото в «Імпорт товарів» (партия 26, ARCH §6): потоково с диска, zip64, сырые имена, CRC                                   |

**Dev**

| Пакет                                                    | Причина                                                                |
| -------------------------------------------------------- | ---------------------------------------------------------------------- |
| `typescript`, `@types/*`                                 | типы (`@types/yauzl` — к `yauzl`, партия 26)                           |
| `tailwindcss`, `@tailwindcss/postcss`                    | стили через токены                                                     |
| `eslint`, `eslint-config-next`, `eslint-config-prettier` | линтинг                                                                |
| `prettier`                                               | форматирование                                                         |
| `husky`, `lint-staged`                                   | проверки на pre-commit                                                 |
| `@commitlint/cli`, `@commitlint/config-conventional`     | Conventional Commits                                                   |
| `vitest`                                                 | тесты                                                                  |
| `@playwright/test`                                       | скриншоты и сверка дизайна (этап 1, `scripts/design-compare`)          |
| `lighthouse`                                             | мобильный аудит Performance/Accessibility (`pnpm lighthouse`, этап 3a) |
