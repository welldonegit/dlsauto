# Безопасность перед сдачей: Payload, Node, JSON-LD — отчёт (19.12.2026)

Промпт — `STAGE_SECURITY_FINAL_PROMPT.md`, основание — `STAGE_SECURITY_AUDIT_REPORT.md`.
Сделаны только пункты 1.1, 1.2, 6.1 (решение владельца 19.12); остальное — «Известные риски» ниже
и в DEV_CONTEXT §2. Пуша не было.

## Версии

| | Было | Стало |
|---|---|---|
| `payload`, `@payloadcms/db-postgres`, `next`, `richtext-lexical`, `translations`, `ui` (транзитивно `drizzle`, `graphql`) | 3.92.1 | **3.97.0** (одна версия у всех) |
| Node (`ARG NODE_VERSION` в Dockerfile — одна на все стадии через `base`; CI `setup-node`) | 22.16.0 | **22.24.0** (последний 22.x на nodejs.org, 09.12) |
| devcontainer | образ `javascript-node:1-22-bookworm` (плавающий 22.x, сейчас 22.16.0) | + feature `ghcr.io/devcontainers/features/node:1` с `version: 22.24.0` |
| `engines.node` / README | `>=22.0.0` / «22.x» | `>=22.24.0` / «22.24.0» (`.nvmrc` в репо нет и не заводился) |
| pnpm, Next, React | 10.11.0, 16.4.6, 19.3.1 | без изменений |

Lockfile: изменились только пакеты Payload; ушли `bson-objectid` и `deepmerge` (Payload убрал их сам).

**Миграция: нет.** `pnpm payload migrate:create` → «No schema changes detected»; `check:migrations` зелёный;
`pnpm db:migrate` из нового worker-образа на копии базы — «Done», новых миграций не применял.

## Коммиты

| sha | что |
|---|---|
| `803d000` | промпт этапа — **точка отката** (последний коммит до обновления) |
| `8038e9b` | `fix(deps)`: Payload 3.97.0 + lockfile + README |
| `06bb1cb` | `fix(deps)`: Node 22.24.0 — Dockerfile, CI, devcontainer, engines, README |
| `e6cfa76` | `fix(seo)`: `jsonLdHtml()` во всех 7 JSON-LD, юнит-тест |
| (этот) | docs: отчёт, известные риски в DEV_CONTEXT §2, ROADMAP |

Откат: `git revert e6cfa76 06bb1cb 8038e9b` (или деплой образа из `803d000`). База не менялась —
откат кода достаточно.

## Шаг 0. Разбор release notes (без кода)

**Payload 3.93.0–3.97.0** (GitHub releases):
- Ломающее (3.94.0): минимальный Node 22.23.5 → у нас 22.24.0; Next ≥ 16.4.5 → у нас 16.4.6; React `^19.3.1` → у нас
  19.3.1. Совместимо.
- Ломающее (3.97.0): mongoose 9 в `db-mongodb` — у нас Postgres, не касается.
- Схема: «long index and foreign key names» (drizzle, 3.94.1) — дифф схемы пустой, на нас не повлияло.
- Поведение, которое могло задеть: «negated operators on arrays/hasMany match no rows» (3.95.0) — наши
  `not_equals`/`not_in` только по скалярным полям (`status`, `needsReview`, `number`, `payment.paid`); «require admin
  permissions for first-party server functions» (3.97.0) — наши пользователи админки — персонал, проверено входом и
  сохранением. Остальное — исправления безопасности (3.93.0, 3.94.2, 3.97.0: составные `and`/`or` в drizzle, read
  access в связях, черновиках, копиях, cookie во внешних загрузках) и багфиксы.
- Новых миграций Payload не приносит.

**Node 22.17–22.24** (CHANGELOG_V22): 22.17 — депрекейшны (`http`-классы без `new`, `shell: ""`, HTTP/2 priority) —
не используем; 22.18 — type stripping по умолчанию (наши `.ts` запускает `tsx`, на него не влияет); 22.20 — OpenSSL
3.5; 22.22.x–22.24.0 — security-релизы (в т. ч. CVE-2026-21710 `__proto__` в заголовках, исправлен в 22.22.2).
Ломающего для нас нет.

## Проверки

**`pnpm quality` в чистом окружении, как в CI** — `git archive HEAD` в контейнере `node:22.24.0-bookworm-slim`
(без Postgres и husky, `CI=true`, env как в CI), `pnpm install --frozen-lockfile`: generate:types, lint (0 ошибок,
2 старых предупреждения), typecheck, test (все зелёные; до правки JSON-LD — 134 файла / 1142 теста, плюс 1 новый), tokens:check,
check:literals, check:container, check:migrations, check:env — exit 0. Шаг `build` — внутри стадии `builder`
при сборке образа (ниже): локальный `pnpm build` в devcontainer падает по памяти (грабля), а стадия `builder`
выполняет ровно `pnpm build`.

**Образы (2 сборки из 3)** — `git archive e6cfa76 | docker build`: `--target web` exit 0 («Compiled successfully»),
`--target worker` exit 0; `node -v` в обоих — v22.24.0.

**Локальный прод-набор** — web-образ на копии локальной базы (`CREATE DATABASE … TEMPLATE dlsauto`), KeyCRM
выключен (ключ не передан), `SITE_ENV=production`:

| Проверка | Результат |
|---|---|
| `/api/health`, `/`, `/catalog`, `/ru/catalog`, `/brand/ford`, `/search?q=турбіна`, `/api/search/suggest` | 200, карточки на месте |
| Страница товара | 200 |
| Маршрут фида `/feeds/google/<key>.xml` | 200, 1061 `<item>`; неверный ключ → 404 |
| Вход в админку (Playwright, форма `/admin/login`) | вход, `/admin` открыт |
| Сохранение товара в админке (поле «Ціна», кнопка «Зберегти») | `PATCH /api/products/1438` 200, тост «Успішно відредаговано», цена на странице товара — с первого запроса |
| Заказ из чекаута (Playwright: самовивіз, оплата при отриманні) | `/order/DLS-100013`, «Замовлення прийнято», в базе `syncStatus: pending` |
| JSON-LD: опубликованный отзыв с `</script><script>…</script><!--` в имени и тексте | в HTML нет живого `<script>window.__xss`; в JSON-LD `</script>`; после `JSON.parse` текст отзыва тот же |
| Гостевой REST: скрытый товар, `draft`, `awaiting_keycrm` (в копии базы два товара переведены в эти статусы) | `where[status]=hidden`, `where[lifecycle][in]=draft,awaiting_keycrm`, `where[id][in]=…`, `and`+`or` в одном `where`, `or` по статусу/жизненному циклу, вложенный `and[or]` — везде `totalDocs: 0`; по id → 404; видимый → 200; без фильтра 1210 = все видимые |
| `pnpm check:revalidation` (локально, на этом наборе) | **10/10 immediate** |
| `pnpm check:seo --index=open` (локально) | 1342 страницы 200, карта сайта 1342/1342, уникальные title, редиректы ок. **Красный** по тем же давним пунктам локальной базы, что в STAGE_POLISH_2: 1177 «description lacks the sku» + 60 групп одинаковых description — шаблоны SEO C1 в локальной базе не применены (`apply:seo-c1`); к обновлению не относится |

В логе web — только «File … is missing on the disk»: в этом devcontainer папка медиа пустая (0 файлов), к обновлению
не относится. Стенд, копия базы и образы удалены.

Наблюдение (не исправлял, сверх задачи): в worker-образе `pnpm` при запуске (`pnpm db:migrate`, `pnpm worker`)
скачивает pnpm через corepack — `corepack prepare` идёт от root, а образ работает от `node`. Так же и на 22.16.0
(проверил отдельно) — не регресс; на сервере нужен доступ к registry.npmjs.org при старте worker/migrate.

`pnpm audit` после обновления: advisory Payload нет; остались `dompurify`, `happy-dom`, `ws` (аудит ждал, что
уйдут вместе с Payload, — нет), `fast-xml-parser`, dev-только `vite`/`esbuild`, Windows-только `cross-spawn`.

## Известные риски (не исправлено)

Таблица — DEV_CONTEXT §2 «Безопасность — известные риски». Кратко:

| # | Риск | Уровень | Причина |
|---|---|---|---|
| 7.1 | `CLIENT_IP_HEADER` = `cf-connecting-ip` при прямом доступе без Cloudflare | высокий, если на проде не задан `x-real-ip` | переменная на сервере, не код — сверить в Dokploy |
| 3.1 | Гостевой REST: служебные поля товара, `pagination=false`, `depth` до 10 | средний | задевает все чтения витрины, отдельная задача |
| 4.1 | Нет `csrf`/`serverURL`, cookie админки `secure: false` | средний | нужна сверка доменов stage/prod |
| 2.1 | CSP в Report-Only, `unsafe-inline`/`unsafe-eval`, `localhost` в `connect-src` | средний | включать после недели отчётов |
| 7.2 | Нет лимитов на поиск, подсказки, доставку, корзину, Обране; лимитер в памяти | средний | лучше в Traefik |
| 4.2 | Блокировка входа по учётке, не по IP | средний / низкий | вместе с 7.2 |
| низкие | GraphQL, открытые `settings`/`donors.notes`/`/api/access`; xlsx без `maxOutputLength`; `formData()` до проверки размера; `x-powered-by`; секрет вебхука остатков в URL; зависимости из `pnpm audit`; root по ключу, правило 3000 | низкий | только персонал / нет данных / решение владельца |

## Что проверить руками (владелец)

- CI на пуше: `quality` → `images` → `promote` зелёные на Node 22.24.0.
- После деплоя на stage: вход в админку, сохранение товара, заказ, фид Prom/Google, импорт таблицы в админке
  (не проверял: он идёт через воркер и файлы).
- devcontainer: пересобрать (`Rebuild Container`) — тогда `node -v` = 22.24.0; до пересборки локально 22.16.0
  (pnpm предупреждает по `engines`, работе не мешает).
- В Dokploy на проде: `CLIENT_IP_HEADER` (риск 7.1).
