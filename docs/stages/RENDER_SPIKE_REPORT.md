# Спайк «Рендер и кэш» — отчёт

Статус: **исследование завершено, решение — черновик ADR 0009 (заменит ADR 008 на этапе 9).**
Код страниц/компонентов/модели в `stage` не менялся — все эксперименты шли в отдельном
git-worktree (`spike/render-cache` во временной папке), в `stage` коммитятся только документы.

Версии (запиненные, не трогал): Next.js **16.4.6** (Turbopack), Payload **3.92.1**,
React 19.3.1, Node 22. Замеры — на прод-сборке (`output: standalone`, `node server.js`),
Postgres из docker compose, сид (26 товаров, 9 категорий, 17 марок, 6 страниц).

Документация, на которую опираюсь (именно v16, а не память):
- Cache Components: https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheComponents
- `use cache` / `cacheLife` / `cacheTag`: https://nextjs.org/docs/app/api-reference/directives/use-cache ,
  https://nextjs.org/docs/app/api-reference/functions/cacheLife , `.../functions/cacheTag`
- `connection()`: https://nextjs.org/docs/app/api-reference/functions/connection
- `revalidateTag` (2 арг, профиль `max`): https://nextjs.org/docs/app/api-reference/functions/revalidateTag
- `unstable_cache` (не удалён в 16): https://nextjs.org/docs/app/api-reference/functions/unstable_cache
- Апгрейд на 16 (удаление `dynamic/revalidate/fetchCache` при cacheComponents):
  https://nextjs.org/docs/app/guides/upgrading/version-16
- ISR + Cache Components: https://nextjs.org/docs/app/guides/incremental-static-regeneration-cache-components
- CDN: https://nextjs.org/docs/app/guides/cdn-caching
- Payload + Next 16 / cacheComponents: https://payloadcms.com/docs/getting-started/installation ,
  https://github.com/payloadcms/payload/pull/16020

---

## 1. Инвентаризация маршрутов

Текущий режим задаёт фронтовый лейаут `src/app/(frontend)/[locale]/layout.tsx` —
`export const dynamic = 'force-dynamic'` (ADR 008): **все** фронт-страницы рендерятся по
запросу (`ƒ`). Данные кешируются в data-layer через `unstable_cache` с тегами коллекций
(ADR 006), поэтому «dynamic» = ре-рендер RSC на запрос, но без похода в БД (кэш-хит).
Личное состояние (избранное, сравнение, просмотренные, «моё авто», счётчики шапки) живёт
в клиентских компонентах (localStorage + cookie `dls_car`) и тянется через `/api/*` с
`no-store` — в кэш страницы не попадает уже сейчас.

Теги ревалидации (hook `afterChange`/`afterDelete` → `revalidateTag(tag,'max')`, ADR 006):
`products` (+`product:<slug>`), `pages` (+`page:<slug>`), `settings`, `brands`, `models`,
`categories`, `part-types`, `donors`, `pickup-points`, `banners`, `reviews`.
Любая правка товара (в т.ч. `price`, `quantity`, `inReserve`, `status`) бьёт тег `products`.
У коллекций `media`, `orders`, `leads`, `users` hook-ревалидации нет.

| Маршрут | Источник данных | Личные данные | Чем сбрасывать кэш | Текущий режим |
|---|---|---|---|---|
| `/` (главная) | `getPage('home')`, `getSettings`, блоки → `getNewestProducts`, `getVehicleModels`, `getReviews`, `getCategoryTree` | нет (сервер); `new Date()` в блоке «Переваги» (дата відправки §5) | теги `pages`,`settings`,`products`,`models`,`categories`,`reviews` | `ƒ` (force-dynamic) |
| `/catalog` | `getCatalog`, `getBrands`, `getCategoryTree`, `getModelsGroupedByBrand` | **cookie `dls_car`** (пред-фильтр «моє авто»), `searchParams` (фильтры/сортировка) | теги `products`,`categories` | `ƒ` |
| `/catalog/[category]` | + `getCategoryTree` | то же | `products`,`categories` | `ƒ` |
| `/brand/[brand]` | `getBrands` + `getCatalog(scope=brand)` | `searchParams`, `dls_car` | `products`,`brands` | `ƒ` |
| `/brand/[brand]/[model]` | + `getModelsByBrand` | `searchParams`, `dls_car` | `products`,`brands`,`models` | `ƒ` |
| `/product/[slugSku]` | `getProductBySku`, `getRecoPool`, `getBrands`, `getModelsGroupedByBrand`, `getSettings` | нет (сервер); клиентские блоки «Підходить на ваше авто»/«Ви дивилися» читают `dls_car`+localStorage и ходят в `/api/favorites` | тег `products` (+`product:<slug>`), `settings` | `ƒ` |
| `/[...slug]` (CMS: про компанію, оферта, політика) | `getPage(slug)`, для `oferta` — `getSettings().fop` | нет | `pages` (+`page:<slug>`), `settings` | `ƒ` |
| `/contacts` | `getSettings`, `getPickupPoints` | нет; **`new Date()`** (відкрито/зачинено) | `settings`,`pickup-points` | **свой** `force-dynamic` |
| `/favorites` | оболочка (SSR), данные — клиент | localStorage `dls_wishlist` + cookie `dls_car`; `/api/favorites` | — (noindex) | `ƒ` |
| `/compare` | оболочка | localStorage `dls_compare`; `/api/compare` | — (noindex) | `ƒ` |
| `/ui` | нет | нет; `notFound()` в проде | — | `ƒ` |
| `not-found` | словарь | **`headers()` → `x-dls-locale`** | — (noindex) | динамический |
| `/api/favorites` (GET) | `favoritesData(skus,car,locale)` | query `skus` (из localStorage), `car` (cookie) | — | `no-store` |
| `/api/compare` (GET) | `compareData(skus,locale)` | query `skus` | — | `no-store` |
| `/api/health` (GET) | свой `pg.Pool` → `SELECT 1` | нет | — | `force-dynamic` |
| `/admin/[[...segments]]` | Payload admin (SPA) | cookie `payload-token` (авторизация) | — | динамический, не кешировать |
| `/api/[...slug]`, `/api/graphql`, `/api/graphql-playground` | Payload REST/GraphQL | cookie авторизации | — | динамический |
| **(этап 6) `/api/webhooks/keycrm/stock`,`/order`** | тело вебхука → правка товара/заказа | секрет/подпись | — | **нет ещё**; должен быть `no-store`, идемпотентный, и **сам звать `revalidateTag('products')`** |
| **(этап 8) `sitemap.xml`, `robots.txt`, hreflang** | — | — | — | **нет ещё** |

---

## 2. Требования владельца → как ложатся на механику Next 16

1. **Главная/статические/каталог/категория/марка/модель/товар — из кэша, мгновенно, сброс по событию, не по таймеру.**
   → Событийный сброс уже есть (теги + `revalidateTag` из hook'ов). «Мгновенно из кэша» без
   похода в БД на запрос даёт либо полностраничный кэш (full-route cache / ISR / PPR-shell),
   либо (как сейчас) кэш data-layer при динамическом рендере. «Не по таймеру» = `revalidate:false`
   / профиль `max` + сброс тегами, а не TTL.
2. **Цена/наличие на товаре и в карточках — актуальны за секунды после события.**
   → Тег `products` бьётся из hook'а; под cacheComponents профиль `max` даёт
   stale-while-revalidate (первый запрос после сброса — старое + фон-обновление, следующий —
   свежее; < секунды под трафиком). Для строгого «read-your-writes» — `{expire:0}` или `updateTag`.
3. **Личные блоки не ломают кэш и не попадают в общий кэш.**
   → Уже так (клиент + `/api no-store`). Под cacheComponents серверные личные части (cookie
   `dls_car` в каталоге) изолируются Suspense-дырой и стримятся на запрос — проверено, утечки нет.
4. **Фильтры каталога — query; поиск — быстро, с кэшем данных.**
   → query-страницы остаются динамическими (на `searchParams`), кешируется data-layer. Поиск
   (этап 4) — тот же принцип: кэш запросов, не кэш страницы.
5. **Корзина/чекаут (этап 5) — никогда из кэша; наличие на сервере.** → `no-store`, динамика, Р28.
6. **Сборка в CI/Docker — без БД.** → Выполняется обоими вариантами (см. §3): ни одна страница
   не ходит в БД на `next build`.
7. **Cloudflare (CDN) впереди.** → см. §3 и §4: кэшируемость на edge блокируют (а) `Set-Cookie:
   NEXT_LOCALE` на каждом ответе из middleware и (б) `Cache-Control: no-store` у динамики/дыр.
   `revalidateTag` **не** чистит CDN — нужен purge CDN в паре со сбросом.

---

## 3. Эксперименты (прод-сборка, цифры)

Методика: `cold` — первый запрос после старта сервера с чистым `.next/cache`; `warm` —
медиана 10 повторов. Полные логи — в scratchpad спайка.

> Общий грабль (оба варианта): прод = `output: standalone` → запускать
> `node .next/standalone/server.js` (не `next start` — он падает). Middleware-rewrite `/`→`/uk`
> в standalone идёт через внутренний self-proxy на `localhost`; `localhost`→`::1` раньше IPv4,
> поэтому сервер **обязан** слушать dual-stack (`HOSTNAME=::`), иначе uk-страницы
> ECONNRESET→30 с→500. Для Docker/Dokploy — проверить резолв `localhost`/`HOSTNAME` в контейнере.

### Базовая линия — текущий `stage` (force-dynamic + unstable_cache + теги)
Сборка без БД: **OK, 42 с.** Все маршруты `ƒ`. Рантайм:

| страница | cold | warm | статус |
|---|--:|--:|--|
| `/` | 967 мс | 34 мс | 200 |
| `/catalog?sort=cheap&promo=1` | 62 мс | 14 мс | 200 |
| `/product/...` | 131 мс | 14 мс | 200 |

(cold главной ≈ разовый бут Payload+коннект; дальше cold дешевле — Payload уже поднят.)
Заголовки главной: `Cache-Control: private, no-cache, no-store` + `Set-Cookie: NEXT_LOCALE` —
**на CDN не кешируется в принципе**. Вывод: быстро на warm, но каждый запрос — ре-рендер на
origin-узле (2 CPU VPS), edge-кэш невозможен.

### Эксперимент B — классика (убрать force-dynamic; ISR + теги)
- B.1 Просто убрать `force-dynamic` у лейаута: сборка без БД OK (36 с), но **все маршруты
  остаются `ƒ`**, полностраничного кэша нет (`private, no-store`). Пусто в prerender-manifest.
- B.2 + `revalidate = false` и `generateStaticParams = () => []` у лейаута: сборка без БД OK
  (26 с), но **главная `/uk`,`/ru` → HTTP 500**: `Page changed from static to dynamic at
  runtime, reason: headers`.
  **Причина:** `not-found.tsx` читает `headers()`; на сборке-без-БД `getX()`→null→`notFound()`
  → рендерит `not-found.tsx` → доступ к `headers()` отравляет статику. Плюс `@payloadcms/next`
  сам использует `next/headers` в своём request-i18n. Листовые параметрические маршруты
  (товар/марка/категория/CMS) полностраничного кэша так и не получили (остались `ƒ`).
- **Вывод B:** в классической модели (без cacheComponents) эти Payload-страницы с
  `notFound()`-гардом **нельзя** конфигом превратить в чистый ISR. Единственный стабильный
  классический режим — текущий `force-dynamic` (= база). Чтобы B заработал, нужен рефактор
  (not-found без `headers()`, изоляция каждого чтения Payload, пер-лист `revalidate`+`generateStaticParams`)
  — это код, а не флаг.

### Эксперимент A — Cache Components (PPR)
Правки, чтобы собралось и поехало (малые, механические):
1. `next.config`: `cacheComponents: true` + `partialPrefetching: true`.
2. Убрать **все** `export const dynamic='force-dynamic'` (лейаут, contacts, api/health) —
   иначе ошибка сборки «не совместимо с cacheComponents» (в 16 `dynamic/revalidate/fetchCache/runtime`
   удалены при cacheComponents).
3. Лейаут: `{children}` в `<Suspense>`; `getSettings` (QuickView) вынести в отдельный
   `<Suspense>`-ребёнок → оболочка лейаута пререндерится без БД.
4. `await connection()` перед каждым чтением текущего времени (дата відправки §5):
   `contacts/page.tsx`, `components/blocks/BenefitsBlock.tsx`.
   (data-layer на `unstable_cache` **оставлен как есть** — под PPR он трактуется как
   динамическая дыра и стримится на запрос, поэтому сборке БД не нужна.)

Сборка без БД: **ПРОХОДИТ** (29–49 с). Все фронт-маршруты **и `/admin`** = `◐ Partial
Prerender` (статическая оболочка + стрим динамики). Рантайм:

| страница | cold | warm | статус |
|---|--:|--:|--|
| `/` | 149 мс | 84 мс | 200 |
| `/catalog?sort=cheap&promo=1` | 222 мс | 26 мс | 200 |
| `/product/...` | 76 мс | 29 мс | 200 |

Заголовки: `x-nextjs-prerender: 1`, `x-nextjs-postponed: 1` (PPR активен), но по-прежнему
`Cache-Control: private, no-store` + `Set-Cookie: NEXT_LOCALE` — **как есть на CDN не кешируется**
(cookie middleware + динамическая дыра).

Проверки требований:
- **Админка:** `/admin` 200 (Payload «Dashboard»), `/admin/login` 200 — бутится (Payload ≥3.81
  оборачивает RootLayout в Suspense, PR #16020).
- **Изоляция cookie** (`/catalog`, `dls_car`): без cookie — 60 ссылок на товар,
  `ranger-1998` — 33, `navara-d40-2005` — 18, `?car=off` — 60. Оболочка общая, личный пред-фильтр
  стримится на запрос — **утечки между посетителями нет.** ✔
- **Ревалидация тегом** (повтор того, что делает hook Payload — `revalidateTag('products','max')`):
  правка цены в БД напрямую (без hook) → страница держит старую цену (кэш) ✔; после вызова
  `revalidateTag('products','max')` → новая цена видна через один фон-рефреш-запрос (< секунды) ✔.
- **Грабля A (подтверждена): `notFound()` отдаёт HTTP 200, а не 404** (`/product/<битый>`,
  `/catalog/<битый>`, `/brand/<битый>`, случайный slug — все 200). Известная проблема
  Next-PPR/Payload (PR #16020). **Ломает SEO §8** (реальный 404 должен быть 404 + noindex).
  Блокер до внедрения A.

---

## 4. Предложение

### 4.1 Таблица «тип страницы → режим → что кэшируется → чем сбрасывается» (целевое, на cacheComponents/PPR)

| Тип | Режим рендера | Что кэшируется | Чем сбрасывается |
|---|---|---|---|
| Главная | PPR: статическая оболочка + стрим блоков | оболочка (пререндер); данные блоков — `unstable_cache`/`use cache` по тегам | теги `pages`,`settings`,`products`,`models`,`categories`,`reviews`; дата відправки — `connection()` (на запрос) |
| Статические/CMS (про компанію, оферта, політика) | PPR-оболочка + стрим контента | оболочка; `getPage` по тегу | `pages`(+`page:<slug>`),`settings` |
| Каталог/категорія/марка/модель | PPR-оболочка; листинг — динамическая дыра (`searchParams`+cookie `dls_car`) | кэш data-layer (`getCatalog` по тегам); сам листинг на edge не кешируется (query/cookie) | `products`,`categories`,`brands`,`models` |
| Товар | PPR-оболочка + цена/наличие стримом | оболочка; `getProductBySku` по тегу | `products`(+`product:<slug>`) — из admin-hook и из KeyCRM-вебхука (этап 6) |
| Обране / Порівняння | динамика, личное (localStorage), noindex; оболочка статична | только клиент; `/api no-store` | — (не кешируется) |
| Пошук (этап 4) | динамика (на `q`), noindex | кэш data-layer (trgm/tsvector); автокомпліт `/api no-store` | `products` |
| Кошик / чекаут (этап 5) | всегда динамика, `no-store` | ничего; наличие проверяется на сервере (Р28) | — |
| Адмінка `/admin`, Payload API | динамика, не кешировать | — | — |
| API `/api/favorites`,`/compare`,`/health` | динамика, `no-store` | — | — |
| Вебхуки KeyCRM (этап 6) | динамика, `no-store`, идемпотентно | — | **сами зовут `revalidateTag('products')`** |
| sitemap/robots (этап 8) | ISR/кэш по тегам | по тегам `products`,`categories`,`brands`,`models` | те же теги |

### 4.2 Рекомендация: **A (cacheComponents/PPR) как целевая архитектура этапа 9; до тех пор — оставить текущий `force-dynamic` (ADR 008).**

Обоснование:
- **B нежизнеспособен** как «кэш страниц»: без рефактора он вырождается в текущий force-dynamic;
  с попыткой ISR — падает на `headers()`-отравлении (not-found + Payload). То есть выбор на деле
  «оставить как есть» против «A».
- **A решает ровно требования владельца:** статическая оболочка мгновенно (и потенциально с
  edge-кэшем), личные части — отдельные стрим-дыры (встроенная изоляция, утечки нет), событийный
  сброс тегами работает, админка бутится, сборка без БД проходит. Это же направление указывает
  сам ADR 008 для этапа 9.
- **A требует малого кода** для старта (флаг + снять 3 force-dynamic + Suspense в лейауте + 2
  `connection()`), остальное — доводка пер-страницы и устранение блокеров.

**Блокеры/риски A (обязательно до перевода прод):**
1. **`notFound()` → 200 вместо 404** (подтверждено) — ломает SEO §8. Нужно: дождаться фикса
   Next/Payload или обойти (напр. не-найдено обрабатывать до PPR-дыры, спец-ответ 404). **Главный блокер.**
2. **Payload 3.92 + cacheComponents — официально лишь «initial support»** («full compatibility
   not guaranteed»): серый флэш при хард-рефреше админки, нестабильные e2e. Полная поддержка —
   цель Payload 4.0. Риск регрессий в админке.
3. **CDN-кэш не «бесплатный»:** `Set-Cookie: NEXT_LOCALE` на каждом ответе + `no-store`
   динамических дыр. Для edge нужно: снять локаль-cookie на кешируемых маршрутах (локаль уже в
   пути `/`,`/ru` — cookie избыточен для роутинга), и настроить CDN-purge в паре с `revalidateTag`
   (Next сам CDN не чистит). Иначе edge-кэша не будет и на A.
4. `revalidate/dynamic/fetchCache/runtime` исчезают при cacheComponents — надо снять все такие
   экспорты (у нас их 3) и выразить динамику через `connection()`/Suspense.
5. Все чтения текущего времени (§5) — через `connection()` (нашёл 2 серверных места).

**План отката:** вернуть `cacheComponents:false` и `export const dynamic='force-dynamic'` в лейаут
(+ contacts, api/health) — один коммит, возвращает базу. Поэтому переход безопасен: ветка-эксперимент,
прод-флаг, мгновенный откат.

### 4.3 План перевода (этап 9), по шагам

1. **Подготовка (не ломает текущую прод-модель):** `not-found.tsx` — убрать `headers()`, брать
   локаль из сегмента/`params`; подготовить честный 404. Тесты: прямой заход на битый URL → 404.
2. **Флаг:** `cacheComponents:true` + `partialPrefetching:true`; снять 3 `force-dynamic`;
   `connection()` в `contacts` и `BenefitsBlock`; Suspense в лейауте (оболочка без БД).
   Проверка: `pnpm build` **без БД** зелёный, все маршруты `◐`.
3. **Пер-страница Suspense/`use cache`:** где нужно — обернуть динамические поддеревья, при
   желании перевести `data-layer` с `unstable_cache` на `'use cache'`+`cacheTag`+`cacheLife`
   (переживает деплой, лучше дружит с CDN). Выбор `max` vs `{expire:0}`/`updateTag` для цены/наличия.
4. **CDN:** снять `NEXT_LOCALE` на кешируемых маршрутах; настроить Cloudflare (кэш оболочек,
   сохранить `Vary: rsc` и `_rsc`, не кешировать `/admin`,`/api`,`/cart`,`/checkout`,`/favorites`,
   `/compare`,`/search`); purge-hook при `revalidateTag`.
5. **Замеры/тесты:** Lighthouse mobile ≥ 90 на прод-сборке (ROADMAP этап 9); регресс на изоляцию
   cookie (два cookie → разный контент), на ревалидацию (правка цены → ≤ секунды), на 404-статусы,
   на сборку-без-БД в чистом клоне (CI + docker `--target web`/`--target worker`).
6. **Объём:** шаги 1–2 — малые (несколько файлов). Шаги 3–4 — средние (пер-страница + Cloudflare +
   worker-webhook на этапе 6). Это полноценный этап 9, не «часок».

### 4.4 Что меняется для будущих этапов

- **Этап 4 (поиск):** страница результатов — динамика на `q`, `noindex`; кэшируется слой данных
  (trgm/tsvector), автокомпліт `/api` — `no-store`. Под A — PPR-оболочка + стрим результатов.
- **Этап 5 (корзина/чекаут):** никогда не кешируется; `connection()`/`no-store`; наличие
  проверяется и резервируется на сервере атомарно (Р28). Серверные экшены — вне кэша.
- **Этап 6 (вебхук остатков KeyCRM):** воркер/роут при изменении `quantity`/`inReserve`/`status`
  **обязан звать `revalidateTag('products')`** (и, при edge-кэше, purge CDN) — иначе цена/наличие
  на кешируемых страницах не обновятся. Это прямое следствие «актуальность за секунды». Фильтры
  листингов уже на `IN_STOCK_WHERE` (reserved/sold не протекают) — кэш это не меняет.

---

## 5. Что НЕ делал / требует ручной проверки
- Полный перевод data-layer на `'use cache'` не делал — под A оставил `unstable_cache` (работает,
  сборка без БД проходит). Перевод — отдельный шаг этапа 9 (плюс к CDN).
- Реальную правку товара через UI админки под A не гонял (REST-PATCH упёрся в валидацию
  `specValues` сид-данных) — ревалидацию проверил эквивалентным in-process вызовом
  `revalidateTag('products','max')`; это ровно то, что делает hook. Проверить руками правкой в
  админке на этапе 9.
- 404→200 под cacheComponents: проверить, не починено ли в свежей минорной Next/Payload к моменту
  этапа 9, прежде чем писать обход.
- Cloudflare-кэш и purge — не настраивал (нет edge в спайке); спроектировано по докам, замер на
  реальном CDN — этап 9/деплой.

---

## 6. Вопросы владельцу (пакетом, с дефолтами)

1. **Когда переключаем режим?** Дефолт: оставить `force-dynamic` (ADR 008) до этапа 9, перевод на
   A — отдельной задачей этапа 9. (Альтернатива: тянуть A раньше — не советую, есть блокер 404.)
2. **Строгость актуальности цены/наличия.** Дефолт: профиль `max` (первый запрос после события —
   старое + фон-обновление, следующий — свежее, < секунды под трафиком). Нужно строгое
   «сразу свежее на первом же запросе» (`{expire:0}`/`updateTag`, чуть дороже)? Дефолт — `max`.
3. **CDN-кэш оболочек на Cloudflare.** Для edge придётся снять `Set-Cookie: NEXT_LOCALE` на
   кешируемых маршрутах (локаль и так в пути `/`,`/ru`). Дефолт: снять cookie, включить edge-кэш
   оболочек + CDN-purge при `revalidateTag`. Ок?
4. **Перевод data-layer на `'use cache'`** (вместо `unstable_cache`). Дефолт: сделать на этапе 9
   вместе с A (переживает деплой, лучше с CDN). Альтернатива — оставить `unstable_cache` (работает).
5. **404 под cacheComponents.** Блокер: `notFound()`→200. Дефолт: не включать A, пока это не
   починено в Next/Payload или не сделан обход; к этапу 9 перепроверить свежие версии (версии
   запинены — обновление отдельной задачей по команде).
