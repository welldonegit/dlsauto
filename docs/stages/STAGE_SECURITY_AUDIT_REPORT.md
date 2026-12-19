# Сессия 3 «Безопасность» — отчёт аудита (19.12.2026)

Промпт — `STAGE_SECURITY_AUDIT_PROMPT.md`. **Только чтение:** код, конфиги,
зависимости, переменные и сервер не менялись. На прод — одиночные GET к публичным
адресам (`https://dlsautorozborka.com`, ~35 запросов с паузой 1 с), без сканеров и
перебора. В админку прода, KeyCRM, Prom не входил. Статус CI посмотреть не смог —
в devcontainer нет `gh`.

Проверено на коммите `4b31bea`; версии: Next 16.4.6, Payload 3.92.1, Node 22.16.0
(`Dockerfile`, `ARG NODE_VERSION`), React 19.3.1.

## Итог: высокий и средний уровень

| # | Находка | Уровень |
|---|---|---|
| 1.1 | Payload 3.92.1 затронут пятью advisory от 17.12 (исправлены в 3.97.0), среди них ошибка составных фильтров доступа в адаптерах БД. Доступ гостя к товарам задан именно составным фильтром (`and`) | **высокий** |
| 1.2 | Node 22.16.0: CVE-2026-21710 — удалённое падение любого HTTP-сервера Node (заголовок `__proto__`); исправлено в 22.22.2, последняя 22.x — 22.24.0 | **высокий** |
| 7.1 | Прод открыт напрямую, без Cloudflare. В compose по умолчанию стоит `CLIENT_IP_HEADER=cf-connecting-ip`. Если на проде не задан `x-real-ip` (DEPLOY §20.4), клиент может подделать заголовок и обойти лимиты, а без заголовка все посетители попадают в одну общую корзину лимита | **высокий, если не задан** — проверка в команде для сервера |
| 6.1 | В JSON-LD нет экранирования `</script>`. Туда попадают имя и текст опубликованного отзыва, которые пишет посетитель | средний |
| 4.1 | В Payload не заданы `csrf` и `serverURL`: список разрешённых источников пуст, проверка Origin для cookie выключена. Защищает только `SameSite=Lax`. У cookie админки по умолчанию `secure: false` | средний |
| 3.1 | Гостю через REST видны служебные поля товара (`keycrmOfferId`, `keycrmIssueText`, `importKey`, `reviewReasons`, `quantity` и др.). Работают `pagination=false` и `depth` до 10 — один запрос заставляет сервер собрать всю базу | средний |
| 2.1 | CSP только в режиме Report-Only, без адреса для отчётов, с `'unsafe-eval'`. В `connect-src` при сборке зашит `localhost` | средний |
| 7.2 | Нет лимитов на поиск и подсказки, на справочники доставки (запросы к API НП/Delivery с нашим ключом), на корзину и Обране. Лимитер держит счётчики в памяти и обнуляется при рестарте | средний |
| 4.2 | Блокировка входа считается по учётной записи, а не по IP. 5 неверных паролей блокируют вход владельцу на 10 минут (настройки Payload по умолчанию) | средний / низкий |

Остальное — низкий уровень или проблем нет (таблицы ниже). Секретов в репозитории
и истории git не найдено. Наружу трассировки не уходят. Закрытые коллекции на проде
отдают 403.

---

## 1. Зависимости

`pnpm audit --prod` (19.12): 18 записей — 1 critical, 6 high, 5 moderate, 6 low.
Все транзитивные, кроме `fast-xml-parser`.

| Находка | Уровень для нас | Доказательство | Правка | Что может сломать / как проверить | CC |
|---|---|---|---|---|---|
| **1.1 Payload 3.92.1** — advisory, исправленные в 3.97.0: GHSA-j962-j98j-3h7v (high, составные фильтры доступа теряют условие — db-postgres/drizzle); GHSA-4h44-73qv-4mq5 (high, поля с закрытым чтением попадают в копии документов); GHSA-x8jh-6gp2-2mqj (high, загрузка внешних файлов может отдать cookie сессии); GHSA-7qh2-rpvf-wqhh, GHSA-49j8-hvjj-w7xh (moderate). Ещё 5 advisory с первой страницы списка и страницы 2–8 не открывал | **высокий**: `Products.access.read` для гостя = `{ and: [...VISIBLE_WHERE] }` (`src/payload/collections/Products.ts:44`), `Reviews` закрывает поле `phone` на уровне поля | [список advisory](https://github.com/payloadcms/payload/security/advisories), [GHSA-j962](https://github.com/payloadcms/payload/security/advisories/GHSA-j962-j98j-3h7v). Мой GET `?where[status][equals]=hidden` и `?where[lifecycle][in]=draft,awaiting_keycrm` на проде → `totalDocs: 0`, но advisory описывает другой вариант запроса, поэтому утечку это не исключает | Обновить все пакеты `payload`/`@payloadcms/*` до 3.97.x вместе (пин, отдельная задача по команде) | Миграции: `migrate:create` после обновления должен сказать «No schema changes»; полный `pnpm quality` + сборка образов в чистом клоне; админка (импорт, фиды, заказы); `pnpm check:revalidation` на локальной прод-сборке | 2–3 ч |
| **1.2 Node 22.16.0** — CVE-2026-21710 (High, DoS через `__proto__` в `req.headersDistinct`, «all Node.js HTTP servers»), CVE-2026-21717 (Medium, HashDoS в `JSON.parse` — у нас есть публичные JSON-маршруты и вебхуки). Брешь в Brotli (CVE-2026-111497) по стороннему источнику требует ≥ 22.23.4. Ноябрьские и декабрьские CVE для 22.x касаются TLS/HTTP2/permission model, у нас TLS завершает Traefik | **высокий** (21710) | [март 2026](https://nodejs.org/en/blog/vulnerability/march-2026-security-releases), [ноябрь](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases), [декабрь](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases), [centralcsp](https://centralcsp.com/en/blog/nextjs-vulnerabilities-2026). Отдельную декабрьскую запись про `JSON.parse` для 22.x не проверял — **не знаю** | `ARG NODE_VERSION=22.24.0` в Dockerfile + devcontainer/CI (пин, по команде) | Нативные модули (`sharp`) пересобираются в образе; `pnpm quality`, сборка обоих таргетов, smoke на stage-сборке | 1 ч |
| **Next 16.4.6** — известных advisory нет: 16.4.5 закрыл всё за 2026 год, 16.4.6 — релиз только с исправлениями ошибок | нет | [centralcsp](https://centralcsp.com/en/blog/nextjs-vulnerabilities-2026), [ноябрьский релиз](https://dev.to/vishall/nextjs-november-2026-security-release-are-you-affected-and-how-to-patch-1645-and-15529-4oo2) (сторонние источники) | — | — | — |
| `fast-xml-parser` 5.11.2: ReDoS в XMLValidator (moderate) и квадратичный разбор (low) | низкий: разбираем только xlsx, загруженные персоналом (импорт, фиды) | `pnpm audit`; GHSA-7cfw-w2rf-f3jc, GHSA-474x-hrwr-fgx4 | Поднять до ≥ 5.12.1 | Тесты импорта Prom и xlsx | 0,5 ч |
| `dompurify` 3.4.15 (1 high, 1 moderate, 5 low) ← monaco-editor ← `@payloadcms/ui` | низкий: работает только в админке, в браузере персонала | `pnpm audit` | Уйдёт с обновлением Payload (1.1) или через `pnpm.overrides` | Поля code/json в админке | — |
| `cross-spawn` 7.0.6 (1 critical, 2 high) ← `cross-env` | неприменимо: уязвимость только на Windows, `cross-env` работает лишь в скриптах package.json | GHSA-ghv9-86vm-4v8m | Не обязательно | — | — |
| `happy-dom` (2 high), `ws` (high) ← `@lexical/headless` | неприменимо: headless-редактор и конвертация HTML→Lexical в коде не используются (grep по `src`, `scripts` пуст) | `pnpm audit` | Уйдёт с обновлением Payload | — | — |
| `esbuild` (moderate) ← drizzle-kit; `semver` ReDoS (moderate) | неприменимо: esbuild опасен только dev-серверу, semver разбирает только наши строки | `pnpm audit` | — | — | — |

## 2. Заголовки

Живой ответ `curl -sI https://dlsautorozborka.com/` (19.12):
`strict-transport-security: max-age=63072000; includeSubDomains; preload`,
`x-content-type-options: nosniff`, `x-frame-options: SAMEORIGIN`,
`referrer-policy: strict-origin-when-cross-origin`,
`permissions-policy: camera=(), microphone=(), geolocation=()`,
`content-security-policy-report-only: …; frame-ancestors 'self'; …`,
`x-powered-by: Next.js, Payload`. Источник — `next.config.ts` (`securityHeaders`).

| Находка | Уровень | Доказательство | Правка | Что может сломать / как проверить | CC |
|---|---|---|---|---|---|
| **2.1 CSP только Report-Only**: нет `report-uri`/`report-to`, поэтому нарушения видны лишь в консоли браузера и никуда не собираются. `script-src` с `'unsafe-inline' 'unsafe-eval'` от XSS почти не защищает. `connect-src https://localhost https://*.localhost`: `DOMAIN` при сборке без env → `localhost`, заголовок вычисляется на сборке. Последнее безвредно, `'self'` покрывает свой домен | средний | заголовок прода выше; `next.config.ts:6,28,36` | Этап 1 — убрать `'unsafe-eval'` и неверный `connect-src`, добавить `report-to`/`report-uri` (свой маршрут-приёмник с лимитом), неделю держать Report-Only. Этап 2 — заголовок `Content-Security-Policy`. Убрать `'unsafe-inline'` из `script-src` можно только с nonce, а nonce требует динамического рендера каждой страницы и спорит с ADR 0009 (PPR) — отдельное решение | **Что сломается при включении (анализ по коду и HTML главной, консоль браузера не смотрел):** inline-скрипты Next (3 на главной, `self.__next_f`) — покрыты `'unsafe-inline'`; GTM сейчас выключен (`gtmId` пуст) — при включении его теги Custom HTML могут требовать `unsafe-eval`; Monaco в админке (поля code/json) создаёт воркеры из `blob:`, а `worker-src` не задан и падает на `script-src` без `blob:` — **вероятно, сломается**, нужен `worker-src 'self' blob:`; карта Google на «Контактах» (`frame-src https://www.google.com`) — покрыта. Нужен ли `'unsafe-eval'` бандлам Next и Payload в проде — **не знаю**, ответят только отчёты Report-Only. Проверка: Playwright по ключевым страницам и админке (импорт, фиды, медиа) с `page.on('console')` на «Content Security Policy», затем отчёты за неделю | 3–4 ч |
| `X-Frame-Options: SAMEORIGIN` + `frame-ancestors 'self'` (пока только в Report-Only) | ок | заголовок | Повторить `frame-ancestors` в enforce-CSP | — | — |
| HSTS 2 года + `includeSubDomains; preload` | ок, с оговоркой | заголовок | Ничего. В preload-список домен не отправлен — и не надо, пока все поддомены не на HTTPS | `includeSubDomains` уже действует на все поддомены: новый поддомен без TLS не откроется | — |
| `x-powered-by: Next.js, Payload` раскрывает стек | низкий | заголовок | `poweredByHeader: false` в next.config. Payload дописывает свой — **не знаю**, отключается ли он отдельно | Ничего не ломает; `curl -I` | 0,2 ч |
| nosniff, Referrer-Policy, Permissions-Policy | ок | заголовок | — | — | — |

## 3. Доступ к данным (REST / GraphQL)

Сводка по коду (`src/payload/access/index.ts`, `access` коллекций):

- **Закрыто для гостя** (staff или admin): `orders`, `leads`, `lead-photos`, `users`,
  `telegram-messages`, `price-pushes`, `import-*`, `keycrm-*`, `shipping-cache`,
  глобалы `feeds` (ключи фидов) и `price-pause`. **На проде GET → 403** для `users`,
  `orders`, `leads`, `lead-photos`, `telegram-messages`, `price-pushes`,
  `import-batches`, `keycrm-checks`, `shipping-cache`, `globals/feeds`,
  `globals/price-pause`.
- **Только опубликованное:** `pages`, `banners`, `brands`, `models`, `categories`,
  `vacancies`, `search-synonyms`, `reviews` (`phone` закрыт на уровне поля,
  `Reviews.ts:67`). Товары — `VISIBLE_WHERE`. На проде: скрытые и черновые товары
  → 0, неопубликованные страницы → 0, отзывы → 0 опубликованных.
- **Открыто всем:** `media`, `donors`, `part-types`, `pickup-points`, глобалы
  `settings` (ключ monoPay закрыт `access.read: () => false`, `Settings.ts:448`;
  на проде его нет в ответе), `seo`, `vacanciesPage`.
- **GraphQL:** маршрут `POST /api/graphql` включён, те же правила доступа;
  playground и introspection в проде выключены по умолчанию Payload
  (`disablePlaygroundInProduction`, `disableIntrospectionInProduction`;
  `GET /api/graphql-playground` → 404). Сайт GraphQL не использует (grep: только
  сгенерированные маршруты).

| Находка | Уровень | Доказательство | Правка | Что может сломать / как проверить | CC |
|---|---|---|---|---|---|
| **3.1** Гостю через `GET /api/products` видны служебные поля: `promId`, `keycrmOfferId`, `keycrmProductId`, `needsReview`, `reviewReasons`, `keycrmIssue*`, `importKey`, `importBatch`, `quantity`, `inReserve`, `searchKeywords`, `lifecycle`, `previousSkus`. Публичный REST принимает `pagination=false`/`limit=0` и `depth` до `maxDepth` 10 — один запрос заставляет сервер собрать ~1,2 тыс. товаров со связями. Тяжёлый запрос на проде **не запускал** | средний (утечка служебных данных + DoS одним запросом) | прод: `GET /api/products?limit=1&depth=0` → поля выше, `totalDocs 1245`; `limit=-5` принимается; `node_modules/payload/dist/config/defaults.js:68` (`maxDepth: 10`) | Вариант А (проще): гостю закрыть REST-чтение коллекций, которые витрина читает через Local API (у нас `overrideAccess: false` в `src` не встречается, клиент REST коллекций не зовёт — grep). Открытым оставить `media` (файлы `/api/media/file/*`). Вариант Б: `access.read: isAdminOrManagerField` на служебных полях + `maxDepth: 2`. Плюс `graphQL: { disable: true }` | А: всё, что ходит в REST без входа. Сейчас таких мест нет, но проверить пикер «Донор» в админке (он с входом) и `GET /api/donors` из «Ще з цього авто» (`src/lib/product-import/actions.ts:263` — комментарий, проверить фактический вызов). Проверка: витрина на прод-сборке (каталог, товар, Обране, поиск, корзина), админка (импорт, фиды), `curl /api/products` → 403 | 1–2 ч |
| GraphQL не нужен витрине | низкий (лишняя поверхность атаки) | см. выше | `graphQL: { disable: true }` в `buildConfig` | Админка Payload 3 работает через REST — **проверить** обход админки после выключения | 0,3 ч |
| `settings` открыт гостю: `notifyEmail` (сейчас пуст), `keycrmBaseUrl` (пуст), заглушки `fop` | низкий | прод `GET /api/globals/settings` | При варианте А закрыть глобалы для гостя; иначе — `isAdminOrManagerField` на `notifyEmail`, `keycrmBaseUrl` | Витрина читает settings через Local API — не заденет | 0,3 ч |
| `donors.notes` («Примітки») читается гостем | низкий (сейчас доноров 0) | `Donors.ts:51`, прод `GET /api/donors` → 0 | Закрыть поле на чтение для гостя | Карточка донора на витрине не показывает `notes` — проверить | 0,2 ч |
| `GET /api/access` и `/api/users/me` отвечают гостю | низкий (карта полей, данных нет) | прод → 200 | Штатное поведение Payload; ничего | — | — |

## 4. Вход в админку

| Находка | Уровень | Доказательство | Правка | Что может сломать / как проверить | CC |
|---|---|---|---|---|---|
| **4.1** `csrf` и `serverURL` не заданы → `config.csrf = []`. В `extractJWT` при пустом списке cookie принимается с **любым** `Origin`. Защищают только `SameSite=Lax` (по умолчанию) и то, что браузер не шлёт cookie на cross-site POST. Свои маршруты импорта проверяют `Sec-Fetch-Site`/`Origin` (`src/lib/product-import/http.ts`); эндпоинты Payload — `price-pause/apply`, `feeds` (`rotateKey` и др.), `orders/:id/cancel`, обычные REST-записи — без такой проверки | средний | `src/payload.config.ts` (нет `csrf`/`serverURL`); `node_modules/payload/dist/auth/extractJWT.js:19–29`; `config/sanitize.js:341` | `serverURL: getSiteUrl()` (тогда Payload сам кладёт его в `csrf`) или явный `csrf: [getSiteUrl()]` | Админка с другого адреса (туннель `localhost`, stage) перестанет принимать cookie: Origin не совпадёт. Сборка без env: `getSiteUrl()` на сборке → проверить, что значение берётся в рантайме. Проверка: вход и правка в админке прода; `curl -H 'Origin: https://evil.example' -b payload-token=… -X POST` → 401/403 | 1 ч |
| Cookie `payload-token`: `secure: false`, `sameSite: 'Lax'` (по умолчанию Payload), httpOnly | низкий (HSTS не даёт уйти на http) | `collections/config/defaults.js` (`addDefaultsToAuthConfig`) | `auth.cookies.secure: process.env.NODE_ENV === 'production'`; можно `sameSite: 'Strict'` | `Strict` не мешает админке на том же домене; dev на http — `secure` только в проде. Проверка: Set-Cookie при входе | 0,3 ч |
| **4.2** `maxLoginAttempts` 5, `lockTime` 10 мин, `tokenExpiration` 2 ч (по умолчанию). Блокируется **учётная запись**: зная email владельца, любой запирает ему вход на 10 мин и может повторять. Лимита по IP на `/api/users/login` нет. Сброс пароля: `forgotPassword.minRequestInterval` 15 с | средний / низкий | там же; `Users.ts` (`auth: true`, без настроек) | Лимит по IP на логин (правило в middleware на `POST /api/users/login`, тот же `checkRateLimit` + `resolveClientIp`); блокировку учётки оставить | Общая корзина при неверном `CLIENT_IP_HEADER` (7.1) заперла бы логин всем. Проверка: 6 неверных входов с одного IP → 429, вход с другого работает | 1 ч |
| CORS: `cors: []` → Payload не ставит `Access-Control-Allow-Origin` | ок | `config/defaults.js:44` | — | — | — |
| Первый админ из env (`PAYLOAD_ADMIN_EMAIL/PASSWORD`, `onInit`) создаётся только на пустой базе | низкий | `payload.config.ts` (`onInit`) | После запуска убрать переменные из Dokploy (проверить в команде для сервера) | — | — |

## 5. Загрузка файлов

| Находка | Уровень | Доказательство | Правка | Что может сломать / как проверить | CC |
|---|---|---|---|---|---|
| Публичная загрузка `POST /api/lead-photo`: тип — по первым байтам (`sniffImageType`), фото перекодируется в JPEG через sharp, лимиты размера, количества (`LEAD_PHOTO_MAX`) и частоты по IP, бот-ловушка, имя файла — UUID | ок | `src/app/api/lead-photo/route.ts`, `src/lib/leads/photo-upload.ts` | — | — | — |
| `request.formData()` читает всё тело до проверки размера. `proxyClientMaxBodySize: '11mb'` ограничивает буфер middleware; обрежет ли это тело для route handler и есть ли лимит тела в Traefik — **не знаю**, на проде не проверял (это был бы тест нагрузкой) | низкий | `next.config.ts` (`experimental.proxyClientMaxBodySize`) | Отсекать по `Content-Length` до `formData()` (> 11 МБ → 413) | Ничего, если порог ≥ реального тела формы. Проверка: локально `curl` с телом 50 МБ → 413 | 0,5 ч |
| Импорт ZIP (админ/менеджер): `yauzl`; отказ на опасный путь (`unsafePathReason`), symlink, пароль, вложенный архив; лимиты на запись 40 МБ, сумму распакованного 8 ГБ, коэффициент сжатия 200, 5000 записей; тип по сигнатуре; сверка свободного места; `limitInputPixels` 60 Мп | ок | `src/lib/product-import/archive.ts:155–195`, `limits.ts`, `sniff.ts` | — | — | — |
| **5.1** xlsx-ридеры распаковывают части через `inflateRawSync` **без** `maxOutputLength`: таблица импорта (10 МБ сжатая → до гигабайт) и `keycrm-stocks` (загрузка выгрузки Prom в глобале «Фіди»). Zip-бомба роняет web по памяти | низкий (только персонал) | `src/lib/xlsx/zip.ts:90`, `src/integrations/prom/xlsx.ts:57` | `inflateRawSync(data, { maxOutputLength: 100 * MB })` + проверка размера из центрального каталога | Реальные таблицы < 2 МБ распакованными. Проверка: юнит с бомбой (1 МБ → 1 ГБ) даёт понятную ошибку | 0,5 ч |
| XML в xlsx: `fast-xml-parser` 5 — внешние сущности (XXE) не загружает, лимиты на сущности по умолчанию (`maxEntitySize` 10000, `maxEntityCount` 1000). `decodeEntities` на `&#99999999;` бросит `RangeError` (`String.fromCodePoint`) — разбор файла падает с ошибкой, а не тихо | низкий | `node_modules/fast-xml-parser/src/xmlparser/OptionsBuilder.js:96–100`; `src/integrations/prom/xlsx.ts:100–110` | Проверка `code <= 0x10FFFF` | — | 0,2 ч |
| Медиа в админке: правила Payload `upload` (mime по сигнатуре + sharp) | ок по коду | `src/payload/collections/Media.ts` | — | — | — |
| Импорт Prom (CLI) качает фото по URL из выгрузки (`fetch(url)` без белого списка хостов) | низкий (файл даёт владелец, запуск вручную) | `src/integrations/prom/create.ts:77` | Белый список `images.prom.ua` | — | 0,2 ч |

## 6. Ввод пользователя

| Находка | Уровень | Доказательство | Правка | Что может сломать / как проверить | CC |
|---|---|---|---|---|---|
| **6.1** JSON-LD: `dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}` — `</script>` и `<!--` не экранируются. В разметку попадают `rev.author` и `rev.text` опубликованных отзывов (`src/lib/seo/jsonld.ts:114–122`), их пишет посетитель (`submitReview`), публикует менеджер. Отзыв с `</script><script>…` после публикации исполнится у всех посетителей товара: CSP в Report-Only и с `'unsafe-inline'` не остановит. То же для названий и описаний товаров из импорта | средний (нужна публикация менеджером) | `src/components/seo/JsonLd.tsx:9` + 6 страниц с тем же шаблоном (`catalog`, `favorites`, `brand/**`) | Одна функция `jsonLdHtml(data)` = `JSON.stringify(data).replace(/</g, '\\u003c')` во всех 7 местах + юнит на `</script>` | JSON-LD остаётся валидным JSON (`<` — тот же символ). Проверка: Rich Results Test на товаре с отзывом, `scripts/check-seo.mjs` | 0,5 ч |
| Сырой SQL: все `sql\`…\`` (drizzle) и `pool.query` — с параметрами `${…}`/`$1`. `sql.raw` и склейки строк нет. `tsqueryFor` оставляет только буквы и цифры. В `LIKE` попадают нормализованные значения | ок | `src/lib/data/search.ts:118–235`, `src/lib/keycrm/*.ts`, `src/worker/*.ts` (grep `sql.raw` — пусто) | — | — | — |
| Другого `dangerouslySetInnerHTML`, `innerHTML`, `eval` нет. Тексты страниц — Lexical-рендер (React-экранирование) | ок | grep по `src` | — | — | — |
| Telegram (`parse_mode=HTML`): всё, что ввёл клиент, проходит через `esc()` (& < > "), свободный текст — через `compose(esc(raw))`, обрезка не режет тег или сущность | ок | `src/integrations/telegram/html.ts`, `messages.ts:111–126` | — | — | — |
| SSRF: сервер ходит только на фиксированные хосты (НП, Delivery, KeyCRM, monoPay, Prom, Telegram, Resend). Адрес из запроса посетителя нигде не становится URL. `next/image` — только локальные пути (`images.localPatterns`, без `remotePatterns`) | ок | `src/integrations/*`, `next.config.ts` | — | — | — |

## 7. Лимиты частоты

Есть (`src/lib/rate-limit.ts`, окно фиксированное, счётчики в памяти процесса web):
заказ `order:<ip>` 5 / 10 мин (`ORDER_RATELIMIT_*`), заявка `lead:<ip>` 5 / 10 мин,
отзыв `review:<ip>` 5 / 10 мин, фото заявки `lead-photo:<ip>` 5×N / 10 мин.

| Находка | Уровень | Доказательство | Правка | Что может сломать / как проверить | CC |
|---|---|---|---|---|---|
| **7.1** IP посетителя берётся из `CLIENT_IP_HEADER`, в compose по умолчанию `cf-connecting-ip`. DNS прода указывает прямо на сервер (`194.28.86.230`), в ответах нет `cf-ray`/`server: cloudflare` — Cloudflare **не** проксирует. Если на проде переменная не переопределена на `x-real-ip` (DEPLOY §20.4 это требует): (а) клиент сам присылает `CF-Connecting-IP: <любое>` и обходит все лимиты; (б) обычные посетители без заголовка получают `unknown` — **одна корзина на всех**, и 5 заказов за 10 мин от разных людей закрывают заказ всем | **высокий, если не задано**; иначе ок | `deploy/dokploy/prod.compose.yml:102`, `src/lib/client-ip.ts`, `docs/DEPLOY.md:1386`; `getent ahosts` → 194.28.86.230 | Проверить командой для сервера (п. 7 вывода). Если `cf-connecting-ip` — задать `CLIENT_IP_HEADER=x-real-ip` в Dokploy + Deploy. Кодом: дефолт в prod-compose сменить на `x-real-ip` | `x-real-ip` должен ставить Traefik (DEPLOY так пишет) — проверить, что Traefik перезаписывает присланный клиентом заголовок. Проверка: 6 заказов с одного адреса → отказ на 6-м, с другого — проходит | 0,3 ч |
| **7.2** Без лимита: `GET /api/search/suggest` и `/search` (полнотекст + триграммы на каждый запрос), `GET /api/shipping/cities`, `/warehouses` (промах кэша → запрос к API НП/Delivery с нашим ключом), `GET /api/cart` (до 200 SKU), `/api/favorites`, `/api/home/vehicle-cards`. Каждый уникальный поисковый запрос — отдельная запись `unstable_cache` на диске контейнера: перебор уникальных строк растит `.next/cache` | средний | маршруты в `src/app/api/*` (нет `checkRateLimit`); `getSearchResults = cachedRead(...)` | Лимит на уровне Traefik (middleware `rateLimit` по IP для `/api/` и `/search`) — без кода приложения; либо `checkRateLimit` в маршрутах. Поиск — не кэшировать уникальные хвосты (ключ только для частых запросов) или ограничить длину | Слишком тесный лимит режет автоподсказку (запрос на каждые 150 мс ввода) — порог ≥ 60/мин на IP. Проверка: `hey`/`ab` на локальной сборке, не на проде | 1–2 ч |
| Лимитер в памяти: рестарт или Deploy его обнуляет, при нескольких репликах web счётчики свои у каждой. Сейчас реплика одна | низкий | `src/lib/rate-limit.ts` | Ничего, пока web один; иначе Redis/Postgres | — | — |
| Вебхуки KeyCRM и monoPay без лимита, но с секретом или подписью (п. 8); ошибка подписи monoPay перезапрашивает ключ не чаще раза в 10 мин | ок | `src/app/api/webhooks/monopay/route.ts`, `src/integrations/monopay/index.ts:288` | — | — | — |

## 8. Вебхуки и ключи

| Находка | Уровень | Доказательство | Правка | Что может сломать / как проверить | CC |
|---|---|---|---|---|---|
| KeyCRM order: секрет в `X-DLS-Webhook-Secret`, сравнение sha256 + `timingSafeEqual`, при ошибке → 404. Повторы и устаревшие события отсекаются по `status_changed_at` (Р87) | ок | `src/integrations/keycrm/webhook.ts:14–20`, `src/app/api/webhooks/keycrm/order/route.ts` | — | — | — |
| KeyCRM stock: секрет в **пути** URL (KeyCRM не умеет свои заголовки). Сравнение за постоянное время. Секрет оседает в журналах доступа Traefik и KeyCRM | низкий | `src/app/api/webhooks/keycrm/stock/[secret]/route.ts` | Ничего (ограничение KeyCRM); при утечке журналов — менять секрет вместе с ключами KeyCRM | — | — |
| monoPay: подпись ECDSA `X-Sign` по сырому телу (`createVerify('SHA256')`), идемпотентность и порядок по `modifiedDate` | ок | `src/integrations/monopay/index.ts:259–312`, `route.ts` | — | — | — |
| Ключи фидов — в пути `/feeds/<platform>/<key>.xml`, `timingSafeEqual` по хешу, неверный ключ → 404, `X-Robots-Tag: noindex` | ок | `src/lib/feeds/platforms.ts:54`, `src/app/feeds/[platform]/[file]/route.ts` | — | — | — |
| Внутренний `POST /api/internal/revalidate`: токен из `PAYLOAD_SECRET`, `timingSafeEqual`, принимает только разрешённые теги, до 500 | ок | `src/lib/keycrm/revalidate.ts:29`, `route.ts` | — | — | — |
| **Секреты в репозитории и истории:** 727 коммитов, поиск по шаблонам (токены Telegram-ботов, `ghp_`/`github_pat_`, приватные ключи PEM, AWS, Resend `re_`, присваивания `*_KEY/TOKEN/SECRET/PASSWORD` с длинным значением, секрет stock-вебхука в URL, `key=` фидов, `chat_id`). Найдены только заглушки (`change-me…`, `build-only-secret`). `.env` никогда не попадал в историю (в git только `.env.example`) | ок | `git log --all -p` + grep (gitleaks в devcontainer нет — поиск по регэкспам, а не полным набором правил) | По желанию — разовый прогон gitleaks в CI | — | — |

## 9. Ошибки

| Находка | Уровень | Доказательство | Правка | Что может сломать / как проверить | CC |
|---|---|---|---|---|---|
| Наружу трассировки не уходят: неверный `where` → 400 «path cannot be queried», неверный id → 404 «Не знайдено», чужой глобал → 404, `../` в `/api/media/file` → 403. Маршруты импорта отдают «Помилка сервера», детали — только в лог. Next в проде показывает digest вместо стека | ок | прод (GET выше), `src/lib/product-import/http.ts:47–52` | — | — | — |
| В тексте ошибок интеграций (`IntegrationError`) есть URL запроса, но он идёт только в лог | ок | `src/integrations/http.ts:93,114` | Следить, чтобы ключ API не попадал в URL (у НП он в теле) | — | — |

## 10. Сервер (по коду; факты — из команды ниже)

`deploy/server-setup.sh` задумывает: `PasswordAuthentication no`,
`PermitRootLogin prohibit-password` (root по ключу — запасной вход, DEPLOY §3),
ufw 22/80/443, fail2ban, unattended-upgrades, юнит `dlsauto-panel-port-guard`
(DOCKER-USER, порт 3000). Postgres в prod-compose без `ports:`, наружу не публикуется.
После восстановления 15.12 на новом IP всё это **не проверено** — проверяет команда.

| Находка | Уровень | Правка | Что может сломать | CC |
|---|---|---|---|---|
| root по ключу разрешён (по замыслу). Промпт просит «без root» | низкий (решение владельца) | `PermitRootLogin no` — **только** после проверки, что `deploy` + `sudo` работают (DEPLOY §3 п. 4–5) | Потеря root-входа, если у `deploy` нет пароля для sudo (так было 05.12) | 0,2 ч |
| Правило DOCKER-USER для 3000 могло не пережить восстановление | ? | Команда покажет; если нет — DEPLOY §5 | — | — |

### Команда для сервера (только чтение)

Ничего не меняет: только `status`/`show`/`-S`/`-L`/`printenv` выбранных переменных.
Пароли и секреты не печатает: из окружения web показывает только `NODE_ENV`,
`SITE_ENV`, `CLIENT_IP_HEADER`, а `PAYLOAD_ADMIN_*` и `*_SECRET` — только
«задано / не задано».
Пишет отчёт в `~/reports/security-<дата>.txt`.

**Шаг 1 — терминал Mac.** Войти (sudo спросит пароль `deploy` один раз):

```sh
ssh -t deploy@194.28.86.230
```

**Шаг 2 — в открывшейся сессии на сервере** вставить блок целиком:

```sh
sudo -v && mkdir -p ~/reports && F=~/reports/security-$(date +%F-%H%M).txt && {
echo "== 1. OS / pending updates / reboot"; . /etc/os-release; echo "$PRETTY_NAME, kernel $(uname -r)"
apt list --upgradable 2>/dev/null | tail -n +2 | wc -l | sed 's/^/upgradable: /'
apt list --upgradable 2>/dev/null | grep -i -- '-security' | wc -l | sed 's/^/of them security: /'
[ -f /var/run/reboot-required ] && echo "REBOOT REQUIRED" || echo "no reboot required"
systemctl is-active unattended-upgrades; grep -h 'Unattended-Upgrade "' /etc/apt/apt.conf.d/20auto-upgrades 2>/dev/null
echo "== 2. SSH effective config"; sudo sshd -T 2>/dev/null | grep -Ei '^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication|pubkeyauthentication|port|maxauthtries) '
echo "== 3. fail2ban"; sudo fail2ban-client status sshd 2>&1 | grep -E 'Currently|Total' || echo "fail2ban sshd jail: not found"
echo "== 4. ufw"; sudo ufw status verbose
echo "== 5. DOCKER-USER (port 3000 guard)"; sudo iptables -S DOCKER-USER; sudo ip6tables -S DOCKER-USER 2>&1
systemctl is-enabled dlsauto-panel-port-guard 2>&1; systemctl is-active dlsauto-panel-port-guard 2>&1
echo "== 6. Listening sockets (host)"; sudo ss -tulpn | awk 'NR==1 || $5 !~ /^(127\.|\[::1\])/'
echo "== 7. Published docker ports"; docker ps --format '{{.Names}}\t{{.Ports}}' | grep -E '0\.0\.0\.0|:::' || echo "(none published)"
echo "== 8. Postgres published?"; for c in $(docker ps --format '{{.Names}}' | grep -E 'postgres'); do echo "$c: $(docker port "$c" 2>/dev/null || true)"; done
echo "== 9. web env (selected, no secrets)"; W=$(docker ps --format '{{.Names}}' | grep -E '^dlsauto-prod-.*web' | head -1); echo "web: $W"
docker exec "$W" sh -c 'for v in NODE_ENV SITE_ENV CLIENT_IP_HEADER; do eval "echo $v=\${$v-<unset>}"; done; for v in PAYLOAD_ADMIN_EMAIL PAYLOAD_ADMIN_PASSWORD; do eval "[ -n \"\${$v}\" ] && echo $v=SET || echo $v=unset"; done; node -v'
echo "== 10. Docker / Dokploy versions"; docker version --format 'docker {{.Server.Version}}'; docker ps --format '{{.Image}}' | grep -i dokploy | head -2
} 2>&1 | tee "$F"; echo "saved: $F"
```

**Шаг 3 — снаружи, с Mac** (не через туннель; один раз, не скан):

```sh
for p in 3000 5432 6379 8080; do nc -zv -w 5 194.28.86.230 $p; done
```

**Что ждём:**
1. `of them security: 0` или близко к нулю; `no reboot required`; `active`.
2. `permitrootlogin prohibit-password` (или `no`); `passwordauthentication no`; `kbdinteractiveauthentication no`.
3. jail `sshd` есть.
4. `Status: active`, `Default: deny (incoming)`, разрешены только 22, 80, 443.
5. В обоих выводах — строка с `--ctorigdstport 3000 … -j DROP`; юнит `enabled` + `active`. Нет строки → правило пропало при восстановлении: DEPLOY §5.
6–7. Наружу слушают только 22, 80, 443 (Traefik). Порт 3000 может стоять в
   `docker ps`: его закрывает правило из п. 5.
8. У postgres пусто — порт не опубликован.
9. `NODE_ENV=production`, `SITE_ENV=prelaunch` (до §21), **`CLIENT_IP_HEADER=x-real-ip`** (не `cf-connecting-ip` — см. 7.1), `PAYLOAD_ADMIN_PASSWORD=unset` (после создания админа не нужен), `node -v` → `v22.16.0`.
10. Для справки.

Снаружи все четыре порта — `timed out`/`refused`. Если 3000 «succeeded» — панель
Dokploy открыта в интернет: применить DEPLOY §5 (это уже правка, по команде
владельца).

---

## Предлагаемый порядок правок (решает владелец)

1. **Сразу, без кода:** команда для сервера → `CLIENT_IP_HEADER`, правило 3000,
   обновления ОС.
2. Обновление Payload → 3.97.x и Node → 22.24.0 (одной задачей, со сборкой в чистом
   клоне).
3. Экранирование JSON-LD (6.1), `csrf`/`serverURL` + `secure` cookie (4.1),
   отключение GraphQL, закрытие служебных полей и гостевого REST (3.1).
4. Лимиты: логин по IP (4.2), поиск и доставка (7.2) — лучше в Traefik.
5. CSP: Report-Only с отчётами и без `unsafe-eval` → неделя → enforce (2.1).
6. Низкий уровень — пачкой: `maxOutputLength` в xlsx, `Content-Length` в фото
   заявки, `poweredByHeader`, `fast-xml-parser`.

## Не сделано и почему

- Консоль браузера для CSP не смотрел: Playwright и dev-сервер промпт не требует
  (CLAUDE.md «Вид проверки»). Выводы раздела 2 — по коду и HTML главной.
- Тяжёлые запросы (`pagination=false`, `depth=10`), тела > 11 МБ и проверку
  блокировки входа на проде не запускал — это нагрузка и перебор.
- Не открывал страницы 2–8 списка advisory Payload и 5 advisory с первой страницы
  (их применимость к 3.92.1 не проверена). Не проверил отдельную декабрьскую
  запись Node про `JSON.parse` для 22.x.
- Статус CI не проверен (`gh` в devcontainer нет).

Источники: [Next.js advisories (обзор)](https://centralcsp.com/en/blog/nextjs-vulnerabilities-2026),
[Next.js ноябрь 2026](https://dev.to/vishall/nextjs-november-2026-security-release-are-you-affected-and-how-to-patch-1645-and-15529-4oo2),
[Payload advisories](https://github.com/payloadcms/payload/security/advisories),
[Node.js март 2026](https://nodejs.org/en/blog/vulnerability/march-2026-security-releases),
[Node.js ноябрь 2026](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases),
[Node.js декабрь 2026](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases),
[OWASP Secure Headers](https://owasp.org/www-project-secure-headers/),
[OWASP XSS Prevention (JSON в script)](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html),
[Payload — Authentication / CSRF](https://payloadcms.com/docs/authentication/cookies),
[Next.js — CSP](https://nextjs.org/docs/app/guides/content-security-policy).
