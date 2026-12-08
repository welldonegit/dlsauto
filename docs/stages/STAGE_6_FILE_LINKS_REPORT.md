# Ссылки в файлах для KeyCRM и фидах — отчёт (08.12)

Промпт — `STAGE_6_FILE_LINKS_PROMPT.md`.

## Шаг 1. Откуда берётся адрес

Источник везде один — `getSiteUrl()` (`src/lib/env.ts`). До правки он давал `https://${DOMAIN}`, а на stage `DOMAIN` — корень (`stage.` дописывается только в правило Traefik), поэтому на stage **все** ссылки, включая canonical, вели на корень. По промпту остановился и спросил; владелец выбрал «getSiteUrl по SITE_ENV».

| Где | Откуда адрес | На stage до → после |
| --- | --- | --- |
| Файл каталога KeyCRM (фото) | `loadKeycrmCatalogItems` → `getSiteUrl()` | `https://<DOMAIN>/api/media/…` → `https://stage.<DOMAIN>/api/media/…` |
| Файл остатков KeyCRM | `keycrm-stocks.ts` — абсолютных ссылок нет (артикул, количество) | — |
| Фид Prom (фото) | `src/lib/data/feeds.ts` `ctx.siteUrl` = `getSiteUrl()` | корень → stage |
| Фид Google (фото, ссылка товара, ссылка канала) | то же | корень → stage |
| Заказ в KeyCRM: фото позиции | `src/worker/keycrm.ts` → `loadDueOrders` → `productPhotoUrls` | корень → stage |
| Заказ в KeyCRM: ссылка на заказ в админке | `order-map.ts` `ctx.siteUrl` из `worker/keycrm.ts` | корень → stage |
| Письмо менеджеру о заказе / заявке (ссылка в админку) | `checkout/actions.ts`, `leads/actions.ts` → `getSiteUrl()` | корень → stage |
| monoPay redirect и webhook | `order-payment.ts` → `getSiteUrl()` | корень → stage |
| canonical, hreflang, metadataBase, sitemap, robots, JSON-LD | `meta.ts`, `layout.tsx`, `sitemap.ts`, `robots.ts`, `seo/jsonld.ts` → `getSiteUrl()` | корень → stage |
| Страница «Фіди» (адрес сайта, ссылки фидов) | `FeedsView.tsx` → `getSiteUrl()` | корень → stage |
| CSP `connect-src` | `next.config.ts` — `DOMAIN` напрямую, `https://*.${DOMAIN}` | уже покрывает stage, не менял |

## Итог

- Сделано: `getSiteUrl()` при `SITE_ENV=staging` отдаёт `https://stage.<DOMAIN>`, иначе `https://<DOMAIN>` (локально — `NEXT_PUBLIC_SITE_URL`). Новых переменных нет: `SITE_ENV` уже задан в web/worker/migrate обоих compose.
- Тест `src/lib/feeds/keycrm-catalog.test.ts`: stage → `https://stage.<DOMAIN>/`, прод → `https://<DOMAIN>/`; без фикса stage-кейс красный (проверено).
- DEV_CONTEXT §6: строка об адресе ссылок (заменила устаревшую «от `DOMAIN`/`NEXT_PUBLIC_SITE_URL`»).
- Проверка: `generate:types`, `lint` (0 ошибок, 2 старых предупреждения в `src/lib/data/index.ts`), `typecheck`, `test` (591/591), `tokens:check`, `check:literals`, `check:container`, `check:migrations`, `check:env` — зелёные. Build, стенды не запускались. Пуша нет.
- Проверить руками после деплоя stage: на «Фіди» адрес `https://stage.<DOMAIN>`; скачанный файл каталога — ссылки на фото `https://stage.…/api/media/file/…` открываются без пароля; canonical страницы — stage-адрес.
- Замечено рядом: `/feeds/…` на stage под basic auth (`isBasicAuthExempt` его не открывает) — Prom/Google фид со stage по ссылке не заберут; фото (`/api/media/file/`) открыты.
- Замечено рядом: monoPay на stage теперь шлёт webhook на stage (`/api/webhooks/*` открыт) — раньше уходил на корень.
