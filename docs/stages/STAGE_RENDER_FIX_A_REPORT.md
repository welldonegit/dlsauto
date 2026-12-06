# Скорость, путь А (шаги 1–3) — отчёт, 06.12.2026

Промпт: `STAGE_RENDER_FIX_A_PROMPT.md`. Аудит: `STAGE_RENDER_AUDIT_REPORT.md`.

## Сделано (коммит на шаг, без пуша)

- **А1** `2c46518` — блоки «Пікапи / Позашляховики / Нові надходження» кэшируют готовые данные карточек (`getVehicleCards`, `getNewArrivalCards`): товары depth 1 + `select` полей карточки, модели depth 0; лого марки — после кэша из `getBrands` (как раньше). Файлы: `src/lib/data/index.ts`, `src/lib/productCard.ts`, `VehiclePartsBlock.tsx`, `NewArrivalsBlock.tsx`; тесты `src/lib/homeCards.test.ts`, `src/lib/data/homeCards.test.ts`.
- **А2** `ba0bd53` — фасетный проход `getCatalog`: depth 0, `select {category, photos}` + один запрос id видео-медиа (`catalogFacetPass`); тест `src/lib/data/catalogFacets.test.ts`.
- **А3** `9aebaa0` — `cachedRead` (`src/lib/data/cache.ts`): `unstable_cache` + React `cache()` на рендер, недостающие аргументы заполняются дефолтами до ключа (`f()` ≡ `f('uk')`). Все 30 чтений `src/lib/data` (index + search) переведены; теги, ключи, `{ expire: 0 }` не тронуты. Вне рендера React `cache()` вызывает функцию напрямую — скрипты/воркер как раньше. Тест `src/lib/data/cache.test.ts`.

## Замеры (прод-образы до = `555f41f`, после = `9aebaa0`; полная база 1405 товаров; web `--cpus=2`; TTFB, медиана из 6 [мин–макс], мс)

| Страница | холодная до | холодная после | после сброса products до | после |
|---|---|---|---|---|
| `/` | 2015 [1845–2347] | 1304 [1250–1407] | 1114 | 630 |
| `/ru` | — | — | 1077 | 628 |
| `/catalog` | 1356 [1218–2083] | 356 [319–454] | 1307 | 303 |
| `/catalog/dvyguny` | 1479 [1348–1745] | 345 [281–497] | 1317 | 276 |
| `/search?q=ford` | 384 | 407 | 252 | 232 |
| `/brand/ford` | 329 | 166 | 223 | 116 |
| товар (TRG02-0029) | 273 | 159 | 167 | 147 |
| тёплая `/` | 598 [503–887] | 51 [42–94] | | |
| тёплая `/ru` | 545 [507–684] | 63 [44–75] | | |

Промахи кэша на холодной главной: **93 → 30** (models-by-brand 68→17, categories 5→1, page 4→2, settings 3→1, brands 3→1, mega-menu 2→1, pickup-points 2→1; блоки: vehicle-models ×2 1,86 млн симв. → vehicle-cards ×2 174 КиБ, newest-products 135 КиБ → new-arrival-cards 13 КиБ). «over 2MB» в логе web: до — 27 (на каждой главной), после — **0**.

Размер записи, макс., после: reco-candidates 270,5 КиБ · catalog 189,6 · search-results 189,6 · vehicle-cards 174,0 · sitemap-products 147,5 · page 31,7 · brands 21,9 · categories 14,3 · new-arrival-cards 13,1 · search-ref 11,3 · sitemap-part-type-models 10,6 · mega-menu 7,3 · product-by-sku 6,5 · reviews 3,9 · sitemap-models 3,1 · models-by-brand 2,4 · seo 2,3 · settings 2,0 · models-grouped 1,7 · search-suggest 1,2 · pickup-points 0,3 · sitemap-pages 0,2 · search-exact 0,1 · has-promo / part-type-model-count / reviews-for-product < 0,1. Все < 2 МБ.

## Идентичность (до ↔ после, md5 видимого текста + множество ссылок на товары + число карточек в RSC)

Совпало на всех 8: `/` (39 ссылок / 295 карточек), `/ru`, `/catalog`, `/catalog?vid=1`, `/catalog/dvyguny`, `/brand/ford?vid=1`, товар в наличии, проданный товар. Для `?vid=1` в копию базы стенда привязаны 2 видео (в рабочей базе ни у одного товара видео нет).

## Свежесть (цена/наличие в БД → сброс `products` → первый запрос)

Цена: товар 8/8, каталог 8/8, главная 8/8. Продажа (`quantity=0`): исчез из каталога и главной 8/8, вернулся после восстановления 8/8. `pnpm check:revalidation` на образе «после» — 10/10 (на отдельной базе с `db:seed --demo`: скрипт завязан на демо-товар `DLS-3C-125`, в полной базе его нет).

## Качество

generate:types, lint, typecheck, test (526/526), tokens:check, check:literals, check:container, check:migrations, check:env — зелёные. Build не гонялся (по промпту — CI). Первый прогон test под нагрузкой стенда: таймаут 5 с в `keycrm/stocks.test.ts` (разбор xlsx), после уборки — зелёный. `docker system df` после уборки: Images 5 / 4.424GB, Containers 1, Volumes 2, Build Cache 0.

## Не проверено

- Статус Actions — `gh` в devcontainer нет.
- В замерах не участвовали `getProduct` (по slug), `getProductByPreviousSku`, `getProductsByModel`, `getPartTypeBySlug` — размер записи не снят (по типу данных — один товар/список карточек модели).

## Замечено рядом (не трогал)

- Футер зовёт `getSettings()/getPickupPoints()/getCategoryTree()` без локали → на `/ru` показывает uk-данные (после А3 это хотя бы одна запись кэша).
- `reco-candidates` (270 КиБ) кэширует полные документы — тот же приём, что А1, если понадобится.
- `check:revalidation` не работает на полной базе (нужен `DLS-3C-125`).
- `keycrm/stocks.test.ts` близко к таймауту 5 с — под нагрузкой падает.
