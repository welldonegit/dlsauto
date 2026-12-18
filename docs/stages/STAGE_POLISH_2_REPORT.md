# Доводка 2 — отчёт (18.12)

Промпт — `STAGE_POLISH_2_PROMPT.md`. Коммиты: `1911039` (шаг 1), `6840141` (шаг 3), `d058a56` (шаг 2),
отчёт — отдельным коммитом. Пуша нет.

## Часть А

### Шаг 1. Оферта без заглушек ФОП — сделано

- Правило уже работало: пустое поле → строки нет, все пустые → нет блока с заголовком. Доработка: поле из одних
  пробелов тоже считается пустым. Правило вынесено в `src/lib/legal/requisites.ts` (`requisiteRows`), юнит-тест —
  `requisites.test.ts` (4 кейса). Разметка блока и порядок строк — как были (`LegalPage.tsx`).
- `settings.fop` выводится **только** на `/oferta` (`[...slug]/page.tsx` → `LegalPage`). В schema.org, письмах,
  Telegram, фидах его нет (греп по `src/`, `scripts/`).
- **Поля необязательные** — очистить можно. Путь: Адмінка → **Налаштування** (Globals) → вкладка **«ФОП»** →
  группа «Реквізити ФОП» → «Назва / ПІБ», «ЄДРПОУ / ІПН», «Адреса» → очистить → «Зберегти».
- В блок «Реквізити» кроме ФОП входят контакты (телефон, email, адрес пункта самовывоза — владелец 09.12). Пока они
  заданы, блок остаётся с этими тремя строками под заголовком «Реквізити» — см. вопрос В1.
- Заглушек `[…]` в `scripts/seed/legal/*.md` **нет**. Есть одна фраза, которая без реквизитов повисает:

  | Файл, строка | Сейчас | Предлагаемая формулировка |
  |---|---|---|
  | `scripts/seed/legal/oferta.md:7` | «**Продавець** — фізична особа-підприємець, реквізити якої вказані в кінці цього договору.» | «**Продавець** — фізична особа-підприємець, що продає товари через сайт dlsautorozborka.com. Контакти Продавця вказані в кінці цього договору.» |

- Заглушки есть в сиде настроек: `scripts/seed.ts:573` — `fop: { name: 'ФОП [ПІБ]', edrpou: '[ЄДРПОУ]', address: '[адреса]' }`.
  Повторный сид настроек вернёт их на сайт. Не менял (вне шага) — вопрос В2.

### Шаг 2. Марка и модель без ряда категорий — сделано

- `CatalogView.tsx`: ряд показывается только на корневом `/catalog` (`showRail = !category && !scope`). Убран на
  `/brand/<марка>`, `/brand/<марка>/<модель>` и — по ответу владельца в сессии — `/brand/<марка>/<модель>/<тип>`.
  Тело страницы получает `data-rail="false"` — отступ после H1 тот же, что на странице категории (06.12).
- Документы: PROJECT_CONTEXT (пункт «Каталог, страница категории» и §5 «Каталог»), DEV_CONTEXT §5 («Счётчики
  категорий равны фильтру»).
- Скриншоты до/после (dev-сервер, Playwright в Docker-образе): `docs/stages/polish2/compare/` —
  `brand-{390,1280}-{before,after}.png`, `model-{390,1280}-{before,after}.png` (Ford, Ford Ranger 1998–2006).
  После: ряда нет, сразу фильтры и выдача. `/brand/ford/ranger-1998/krylo` — ряда нет (HTML).
- **Проверка корневого `/catalog` с фильтром в адресе (без правок):** счётчик **не совпадает** с тем, что открывает
  ссылка. `/catalog?brand=ford`: «Двигуни — 27 деталей», ссылка карточки — `/catalog/dvyguny` (без фильтра), там
  190 деталей. `/catalog?brand=ford&model=ranger-1998`: «Двигуни — 8», по ссылке — те же 190. Без фильтра
  счётчики глобальные и совпадают. Та же проблема, что была на странице марки — вопрос В3.

### Шаг 3. Delivery: отделение в заказ KeyCRM — кода не понадобилось

- Посылка промпта не подтвердилась: отделение Delivery **уже** уходит текстом в `shipping.shipping_receive_point`
  (`src/integrations/keycrm/order-map.ts`, `mapShipping`), как у НП. Разбор Доводки 1 (п. 5) пишет то же: не уходит
  только id отделения (`warehouseRef`, UUID Delivery).
- Текст — тот, что покупатель выбрал из списка Delivery: «название, адрес». Пример из живого справочника Delivery:
  «ЗАПОРІЖЖЯ-2, вул Космічна, 119» — название уже содержит номер отделения.
- UUID Delivery не передаю: в KeyCRM `warehouse_ref` — «UUID складу Нової Пошти (обов'язково з … ID служби доставки
  НП)» (`docs/integrations/keycrm/api.yaml`), менеджеру UUID ничего не даёт. Если нужен — вопрос В4.
- Тест (`order-map.test.ts`): Delivery → `shipping_service: 'Delivery'`, город, отделение текстом; нет
  `delivery_service_id` и `warehouse_ref`. Тесты НП и самовывоза не менялись и зелёные.

### Проверка части А

`generate:types`, `lint` (0 ошибок, 3 старых предупреждения), `typecheck`, `test` (126 файлов, 1064 теста),
`tokens:check`, `check:literals`, `check:container`, `check:migrations`, `check:env` — зелёные. `build` не
запускался (по промпту). Модель данных и зависимости не менялись.

### Проверить руками

1. Админка: очистить три поля «ФОП» (путь выше) → `/oferta`: строк ФОП нет; если контакты заданы — блок
   «Реквізити» с телефоном/email/адресом.
2. После деплоя: страница марки и модели на телефоне и десктопе — ряда нет, корневой `/catalog` — ряд есть.
3. Пробный заказ Delivery (делает владелец). В карточке заказа KeyCRM, блок «Доставка»: служба — текст «Delivery»
   (служба не выбрана из списка: интеграции Delivery у KeyCRM нет), місто — город из чекаута, «Точка видачі» —
   «НАЗВА-N, адреса» как в выпадающем списке чекаута; комментарий менеджера — «Оплата: …».

---

## Часть Б — разбор (кода нет)

### Шаг 4. GTM и события

**4.1. Что уже есть в коде.** `src/lib/analytics.ts` пушит в `window.dataLayer`. GTM не подключён.

| Событие | Где |
|---|---|
| `view_item_list` | `blocks/VehicleCarousel.tsx:158`, `blocks/NewArrivals.tsx:73` |
| `select_item` | `ProductCard.tsx:155`, подсказки поиска `search/HeaderSearch.tsx:100` |
| `view_item` | `product/ProductBits.tsx:15` |
| `add_to_wishlist` | `ProductCard.tsx:152`, `product/ProductBuyActions.tsx:56` |
| `search`, `view_search_results` | `HeaderSearch.tsx:90,101`, `search/SearchResultsTracker.tsx:13` |
| `add_to_cart` | `lib/cartAdd.ts:32,55` |
| `view_cart`, `remove_from_cart`, `begin_checkout` | `cart/CartHost.tsx:110,144,149` (`begin_checkout` — кнопка «Оформити» в корзине) |
| `add_shipping_info`, `add_payment_info` | `checkout/Checkout.tsx:269,276` |
| `purchase` | `checkout/Checkout.tsx:343` — сразу после успешного `placeOrder`, до перехода на `/order/<номер>` или monoPay |
| `generate_lead` | **нет** |

Расхождения с документацией GA4 (исправить при реализации):
- Все события, кроме `purchase`, кладут `items`/`value` на верхний уровень, а не в `ecommerce: {…}`; перед push
  нет `{ ecommerce: null }`. Документация GA4 для GTM показывает обе вещи в каждом примере
  (<https://developers.google.com/analytics/devguides/collection/ga4/ecommerce?client_type=gtm>:
  «`dataLayer.push({ ecommerce: null }); // Clear the previous ecommerce object.`»).
- `item_id` разный: карточки (`view_item`, `select_item`, `add_to_wishlist`, `view_item_list`) шлют id записи
  Payload, корзина и заказ — артикул. Нужно везде артикул.
- `item_category` нет нигде; у `purchase` `value` считается по товарам, без доставки (доставку платит покупатель
  перевозчику — так и оставить).

**4.2. CSP сейчас.** Статическая строка в `next.config.ts` (`contentSecurityPolicy`), **Report-Only** (ничего не
блокирует, нарушения только в консоли), без nonce и без `report-uri`:
`default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https:; connect-src 'self' https://<DOMAIN> https://*.<DOMAIN>;
frame-src 'self' https://www.google.com; font-src 'self' data:; object-src 'none'; base-uri 'self';
frame-ancestors 'self'; form-action 'self'`.

Что нужно по документации:
- Google, «Use Tag Manager with a CSP» (<https://developers.google.com/tag-platform/security/guides/csp>).
  Рекомендует nonce: GTM «propagates the nonce to any scripts that it adds to the page»; без nonce — фолбэк
  «'unsafe-inline' is discouraged». Домены:
  - GTM: script `https://www.googletagmanager.com`, img `https://www.googletagmanager.com`, connect
    `https://www.googletagmanager.com https://www.google.com`.
  - GA4 (без рекламных функций): img `https://*.google-analytics.com`, connect `https://*.google-analytics.com https://*.google.com`.
    С рекламными функциями ещё `*.g.doubleclick.net`, `https://*.google.<TLD>`, `pagead2.googlesyndication.com`,
    frame `https://www.googletagmanager.com`.
  - Предпросмотр GTM: script/style `https://tagmanager.google.com`, style `https://fonts.googleapis.com`,
    img `https://ssl.gstatic.com https://www.gstatic.com`, font `https://fonts.gstatic.com`.
  - Пользовательские переменные JavaScript: «will evaluate to `undefined` in the presence of a CSP unless the
    'unsafe-eval' directive is given» — гайд советует Custom Templates. Про теги «Custom HTML» гайд **ничего не
    говорит** (просмотрены все разделы).
- Meta Pixel: раздела про CSP в документации **не нашли** (<https://developers.facebook.com/docs/meta-pixel/get-started> —
  нет). Из базового кода пикселя: скрипт `https://connect.facebook.net`, запросы `https://www.facebook.com/tr`.
  Это вывод из кода, не требование Meta.
- Next.js, CSP (<https://nextjs.org/docs/app/guides/content-security-policy>): «you must use dynamic rendering to
  add nonces», «Partial Prerendering (PPR) is incompatible with nonce-based CSP». Next сам вставляет инлайн-скрипты:
  без nonce им нужен `'unsafe-inline'` при любом GTM.

**Можно ли без `unsafe-inline` / `unsafe-eval`:**
- Без `unsafe-inline` — только с nonce: `headers()` в лейауте + nonce в `proxy`/middleware. Это прямо противоречит
  CLAUDE.md (не читать cookie/headers на верхнем уровне) и ADR 0009 (переход на PPR) — Next называет nonce и PPR
  несовместимыми. **Рекомендация:** `'unsafe-inline'` оставить (его требует сам Next, не GTM), домены — белым списком.
- Без `unsafe-eval` — можно: прод-сборке Next он не нужен (в документации Next — только для dev). Цена — запрет в GTM
  пользовательских переменных JavaScript.

**Список для владельца (если CSP включим в боевой режим без `unsafe-eval`):**
1. Не использовать «Користувацька змінна JavaScript» (Custom JavaScript Variable) — будет `undefined`.
2. Пиксель и прочие теги — по возможности шаблонами галереи, а не «Користувацький HTML».
3. Любой новый сервис в GTM (TikTok, Hotjar, Google Ads и т. п.) работает только после добавления его доменов в CSP
   — это правка кода, не настройка GTM.
4. Пока CSP Report-Only (как сейчас), ничего из этого не ломается — только сообщения в консоли.

**4.3. Подключение.**
- (а) `@next/third-parties` — «currently an experimental library»
  (<https://nextjs.org/docs/app/guides/third-party-libraries>), новая зависимость. Уточнение к промпту: в таблице
  пропсов `GoogleTagManager` `nonce` нет, но в типах пакета `nonce?: string` есть и пример в CSP-гайде Next его
  использует.
- (б) `next/script` + официальный сниппет GTM — без зависимости.
- **Рекомендация: (б).** Без новой зависимости и экспериментального API; сниппет — тот, что Google показывает
  в гайде CSP; при пустом поле компонент ничего не рендерит.
- Согласование с ADR 0009: ID берётся из `getSettings()` (`unstable_cache` + тег), cookie и headers не читаются —
  оболочка остаётся пререндеримой. Компонент — в лейауте `[locale]/layout.tsx` (там уже `getSettings`).

**4.4. События.**
- `add_to_cart` — `lib/cartAdd.ts` (как есть). `begin_checkout` — кнопка «Оформити» в корзине (как есть; при прямом
  заходе на `/checkout` события не будет — дефолт: оставить так). `purchase` — `Checkout.tsx` после успешного
  `placeOrder` (как есть).
- Состав `ecommerce`, по документации GA4
  (<https://developers.google.com/analytics/devguides/collection/ga4/reference/events?client_type=gtm>):
  `{ ecommerce: null }`, затем `{ event, ecommerce: { currency: 'UAH', value, items: [{ item_id: <артикул>, item_name,
  price, quantity, item_category: <категория> }] } }`; у `purchase` ещё `transaction_id: <номер заказа>`.
  «currency is required if you set value».
- Повтор `purchase`: `purchase` пушится в чекауте **до** перехода и не на странице `/order/<номер>`, поэтому
  обновление `/order/<номер>` его не повторяет; корзина в этот момент уже очищена. Плюс GA4 «deduplicates purchase
  events with the same transaction ID» (<https://support.google.com/analytics/answer/12313109>). Дефолт: guard не
  добавлять. Оговорка: при оплате картой `purchase` уходит до оплаты на monoPay (вопрос Г5).
- `generate_lead` — типы заявок (`src/lib/leads/validate.ts`, `LEAD_FORMS`):

  | Форма | Тип | Считать? (предложение) |
  |---|---|---|
  | футер «Замовити дзвінок», шапка/моб. меню «Замовити дзвінок» | `callback` | да |
  | «Контакти» → «Запитати про деталь», пустой поиск → форма | `ask-about-part` | да |
  | «Запис на СТО», «Ремонт паливної апаратури» | `sto` | да |
  | «Викуп авто на розбірку» | `buyout` | да |
  | «Пригін авто під замовлення» | `car-order` | да |
  | «Відгук на вакансію» | `vacancy` | **нет** — это не клиент |

  Параметр `lead_source` (опционален в GA4) = имя формы (`footer`, `header`, `contacts`, `search`, `sto`, `fuel`, …),
  без `value`. Оговорка: `submitLead` отвечает `ok: true` и на ловушку для ботов, и на повтор в окне дублей
  (`src/lib/leads/submit.ts:88,123`) — клиент их не отличит. При реализации ответ получит признак «засчитано».

**4.5. Поле.** Global `settings`, новая вкладка «Аналітика» (или в «Контакти» — на выбор), текстовое поле
`gtmId` «ID контейнера GTM», необязательное, проверка `^GTM-[A-Z0-9]+$` (пробелы срезаются, регистр приводится к
верхнему). Миграция `pnpm payload migrate:create` (одна колонка `settings.gtm_id`), правка DEV_CONTEXT §4 (строка
settings) и §2 «Аналитика» — в том же коммите. Сейчас модель не менялась (рамки сессии).

**4.6. Строка политики.** В `scripts/seed/legal/polityka-konfidentsiinosti.md` раздел «Використання персональних
даних іншими сервісами» **уже** называет Google Analytics и Facebook. Требования: GA — «You must disclose the use
of Google Analytics, and how it collects and processes data» (<https://marketingplatform.google.com/about/analytics/terms/us/>);
Meta — «чітке та зрозуміле сповіщення на кожній вебсторінці, на якій використовуються наші пікселі», с возможностью
отказаться от таргетинга (Business Tools Terms §3.c, <https://www.facebook.com/legal/technology_terms>). Черновик
дополнения (после первого предложения раздела):

> «Сервіси підключено через Google Tag Manager: Google Analytics 4 (статистика відвідувань) і піксель Meta (Facebook) — для вимірювання реклами. Вони зберігають файли cookie та отримують дані про ваш пристрій і дії на сайті (переглянуті сторінки, додавання в кошик, замовлення). Як Google використовує ці дані: https://policies.google.com/technologies/partner-sites. Вимкнути Google Analytics: https://tools.google.com/dlpage/gaoptout. Налаштування реклами Meta: https://www.facebook.com/adpreferences.»

Текст политики — в Payload; правка сида меняет только новую базу, на проде — правка в админке.

**4.7. Баннер согласия — факты.**
- Google, EU user consent policy (<https://www.google.com/about/company/user-consent-policy/>): обязанности — «for end
  users in the European Economic Area, the UK and Switzerland». Украина не названа. Посетители из ЕС (например, из
  Польши) под неё попадают.
- Meta, Business Tools Terms §3.d: согласие нужно «у юрисдикціях, де вимагається згода … на зберігання й доступ до
  файлів cookie» (пример — ЕС); уведомление (§3.c) — везде.
- GA Terms: согласие «where … required by law».
- Украинское законодательство в этой задаче не проверяли — это вопрос юриста, не документации Google/Meta.

**4.8. План проверки после реализации.**
- CC, локальная прод-сборка (`pnpm build && pnpm start`, Playwright):
  1. Поле пустое → на 5 страницах (главная, каталог, товар, чекаут, `/order/<номер>`) ни одного запроса к
     `googletagmanager.com`, `google-analytics.com`, `facebook.net`; в HTML нет `gtm.js`.
  2. Поле `GTM-TEST123` → в HTML один `gtm.js?id=GTM-TEST123`; по `window.dataLayer`: `gtm.js` → на карточке
     `{ecommerce:null}` + `add_to_cart` → в корзине `begin_checkout` → после заказа `purchase` с `transaction_id` =
     номер; у каждого ecommerce-события перед ним `{ecommerce:null}`.
  3. Консоль: нет сообщений CSP о `googletagmanager.com`/`google-analytics.com`.
  4. Юнит-тесты: валидация ID, состав событий, `generate_lead` по типам.
- Владелец на проде: Tag Assistant (<https://tagassistant.google.com>) → предпросмотр контейнера → пройти
  «в кошик → оформити → замовлення» и форму «Замовити дзвінок»: теги GA4 и пикселя срабатывают на нужных событиях;
  GA4 → «Звіти → У реальному часі»; Meta Events Manager → «Тестові події».

**Объём (оценка CC):** ~1 сессия — поле + миграция, компонент GTM, переделка `analytics.ts` под `ecommerce`,
`generate_lead`, CSP, тесты, прод-проверка.

### Шаг 5. Скидка «Ціна» + «Стара ціна»

**5.1. Где участвует `discountPercent`.**

| Место | Файл | Как |
|---|---|---|
| Админка | `src/payload/collections/Products.ts:481` | поле «Знижка, %», 1–99, рядом с ценой |
| Карточка товара | `src/components/ProductCard.tsx:131-132, 206, 349` | бейдж «−N%», зачёркнутая = `price / (1 − N/100)`; только не закрытый товар |
| Подъём карточки в каруселях | `blocks/VehicleCarousel.tsx:383`, `blocks/NewArrivals.tsx:158` | `data-raised` при скидке или featured |
| Данные карточки | `src/lib/productCard.ts:143`, `src/lib/data/index.ts:396` (select) | |
| Страница товара + липкая панель | `product/ProductView.tsx:189-194, 300, 395-405`, `ProductBuyActions.tsx:133` | только `in_stock` |
| Быстрый просмотр | `src/components/QuickView.tsx:151-152, 521, 546` | |
| «Акції» в меню | `src/lib/data/index.ts:452` `getHasPromo`, `layout/SiteHeader.tsx:18`, `MegaMenu.tsx:697` | `IN_STOCK_WHERE` + `discountPercent > 0` |
| Фильтр «Акція» | `src/lib/data/index.ts:658`, `catalog/CatalogFilters.tsx:395` | `?promo=1` |
| Фиды Prom и Google | `src/lib/feeds/product.ts:64` `oldPrice()`, `feeds/prom.ts:105` (`<oldprice>`), `feeds/google.ts:45` (`price`/`sale_price`) | |
| Витрина `/ui`, сид | `ui/UiShowcase.tsx:690,712`, `scripts/seed.ts:67,463` | демо |
| Корзина, чекаут, заказ | — | не участвует: в заказ идёт `price` |
| Письма, Telegram | — | не участвует |
| schema.org | `src/lib/seo/jsonld.ts:67` | не участвует: Offer только с `price` |
| Передача цены на Prom | `src/integrations/prom/api.ts:76`, `src/worker/price-sync.ts` | не участвует: шлём только `{ id, price }` |
| Импорт (таблица клиента, Prom) | — | колонки скидки нет |

Документ расходится с кодом: `FEEDS_MAPPING.md:50` пишет «price × (1 − discountPercent/100)», а код (и сайт) считает
`price` ценой покупателя. Поправить вместе с реализацией.

**5.2. Модель.**
- `oldPrice` — number, необязательное, целые гривны (как `price`), подпись «Стара ціна», рядом с ценой. Редактируется
  и у связанных с KeyCRM товаров: в KeyCRM такого поля нет.
- Проверка при сохранении в админке: пусто или `oldPrice > price`, иначе ошибка «Стара ціна має бути більшою за ціну».
- Если после смены цены в KeyCRM `oldPrice ≤ price`: скидка **не показывается** нигде (карточка, товар, фиды,
  «Акції»), значение не стирается; в админке у товара подсказка «стара ціна не більша за поточну — знижка не
  показується». Дефолт: не стирать — цена может вернуться.
- «−N%» — из двух цен: `round((old − price) / old × 100)`.
- «Акції» и фильтр: Payload `where` не сравнивает две колонки. Варианты:
  (А) скрытое вычисляемое поле `onSale` (beforeChange: `oldPrice > price`). Цену из KeyCRM воркер пишет через
  `payload.update` (`src/lib/keycrm/prices.ts:216`) — хук сработает; сырых `UPDATE … price` в коде нет.
  (Б) сырой SQL в `src/lib/data`. **Рекомендация — (А)**, это ещё одно поле модели.
- `discountPercent`: акционных товаров 0 (локально 0 из 1405; на проде — по словам владельца). Миграция: перенести
  `oldPrice = round(price / (1 − d/100))` для `d > 0` (на случай, если появятся до реализации), затем удалить колонку.
  Правка DEV_CONTEXT §4 (строка products) и §5 («Скидка …») — в том же коммите.

**5.3. Prom.**
- API `POST /products/edit` (<https://public-api.docs.prom.ua/documentation/Products/schemas/PostProductRequestBody.yaml>,
  копия — `docs/integrations/prom/public-api/`):
  - `oldprice` + `price`: «The discount will be available for **30 days** starting today. The existing discount will
    be removed when "oldprice" and "price" have the same value.»
  - `discount {value, type: amount|percent, date_start, date_end}`, `null` — удалить.
  - «You can not use both fields "discount" and "oldprice"».
  - Что делает один `price` при действующей скидке — **не описано**.
- YML (<https://support.prom.ua/hc/uk/articles/360004963538>): `<oldprice>` — «ціна без урахування знижки»;
  `<discount>` — «застосовується на період у **45 днів**», с `<oldprice>` вместе не использовать.
- Максимальный срок скидки в кабинете — «Максимальний період дії знижки — 45 днів»
  (<https://support.prom.ua/hc/uk/articles/360005215198>).
- Итого: **30 дней** — фиксированный срок `oldprice` через API; **45 дней** — максимум кабинета и срок `<discount>`
  по ссылке YML. В документах проекта верны оба, но про разные пути.
- Сочетание с передачей цены: сейчас шлём только `{id, price}`. Варианты:
  (А) слать `price` + `oldprice`, а при снятии скидки — `oldprice = price`. Срок 30 дней: нужен повтор раньше,
  например раз в 25 дней.
  (Б) `discount {type: amount, value: old − price, date_start: сегодня, date_end: +45 дней}` + `price`, снятие —
  `discount: null`; тоже нужен повтор.
  Рекомендация — (А): проще, одно правило «две цены», снятие документировано. Проба — на одном товаре, как у цены.
- Фид Prom уже шлёт `<oldprice>` (без срока по ссылке Prom ставит 45 дней). При переходе на `oldPrice` — та же логика.

**5.4. Google.**
- Фид: `price` = старая (полная), `sale_price` = текущая. Так уже сделано (`feeds/google.ts`).
  - <https://support.google.com/merchants/answer/6324471>: «continue to submit the full price … in price»,
    «sale price should be less than the price».
  - Аннотации зачёркнутой цены (<https://support.google.com/merchants/answer/9017019>): скидка >5% и <90%, базовая
    цена — 30 дней из последних 200, срок `sale_price` не больше 30 дней. Это правила для перечисленных стран,
    **Украины в списке нет**.
- schema.org (<https://developers.google.com/search/docs/appearance/structured-data/merchant-listing>): `Offer.price` =
  текущая цена + `priceSpecification: { '@type': 'UnitPriceSpecification', priceType: 'https://schema.org/StrikethroughPrice',
  price: <старая>, priceCurrency: 'UAH' }`; «Don't mark the active price with a priceType property». Сейчас зачёркнутой
  цены в разметке нет — добавить в `src/lib/seo/jsonld.ts` + `check:seo`.

**5.5. KeyCRM.** В заказ идёт `price` на момент покупки (`checkout/actions.ts:265` → `order-map.ts`
`products[].price`) — то, что заплатил покупатель. Старая цена в KeyCRM не уходит и уходить не должна. Не меняется.

**5.6. Развилки и объём.** См. вопросы Г1–Г4. Оценка CC: модель + миграция данных + админ-проверка и подсказка
(≈2 ч); витрина — карточка, товар, быстрый просмотр, «Акції»/фильтр (≈2 ч); фиды + schema.org + `check:seo` (≈1,5 ч);
Prom API `oldprice` + повтор (≈2–3 ч + проба владельца); тесты и документы (≈1,5 ч). Итого ~1 сессия; без Prom API — ~0,7.

---

## Вопросы владельцу (с дефолтами)

**Часть А**
- **В1.** Если ФОП пуст, а телефон/email/адрес самовывоза заданы, блок «Реквізити» остаётся с этими строками. Дефолт:
  так и оставить (контакты продавца в оферте полезны). Иначе — показывать блок только при заданном ФОП.
- **В2.** Сид (`scripts/seed.ts:573`) кладёт в ФОП заглушки `[ПІБ]`. Дефолт: заменить на пустые (одна строка,
  отдельным коммитом по команде).
- **В3.** Корневой `/catalog?brand=…`: счётчик карточки по марке, ссылка — во всю категорию. Варианты:
  (а) ссылка карточки несёт фильтр (`/catalog/<кат>?brand=…&model=…`) — **дефолт**;
  (б) при фильтре «Авто» ряд скрыть;
  (в) счётчик глобальный.
- **В4.** Передавать в KeyCRM ещё и id отделения Delivery (UUID) — например, строкой в комментарии менеджера?
  Дефолт: нет, название уже содержит номер отделения.
- **В5.** Правка `oferta.md:7` (формулировка выше) — применить в сиде и в админке? Дефолт: да.

**Шаг 4 (GTM)**
- **Г-GTM1.** Подключение `next/script` + официальный сниппет, без `@next/third-parties` — дефолт.
- **Г-GTM2.** CSP: оставить статическую с `'unsafe-inline'`, добавить домены GTM/GA4/Meta + предпросмотр GTM, убрать
  `'unsafe-eval'` (тогда без пользовательских JS-переменных в GTM), перевести из Report-Only в боевой режим — когда?
  Дефолт: домены добавить, режим Report-Only оставить до отдельного решения.
- **Г-GTM3.** `generate_lead` — все типы, кроме вакансий; `lead_source` = форма. Дефолт: так.
- **Г-GTM4.** Поле — новая вкладка «Аналітика» в «Налаштування». Дефолт: так. Это расширение модели — нужно согласие.
- **Г-GTM5.** `purchase` при оплате картой уходит до оплаты (monoPay может не завершиться). Дефолт: оставить
  (заказ создан, резерв стоит). Вариант — для карты пушить `purchase` на `/order/<номер>` после оплаты, со своим guard.
- **Г-GTM6.** Грузить GTM на prelaunch-проде, если поле заполнено? Дефолт: да — поле пустое, пока владелец не впишет ID.
- **Г-GTM7.** Баннер согласия: по документации Google/Meta для Украины не обязателен, для посетителей из ЕС —
  нужен. Дефолт: без баннера, решение — за владельцем/юристом.
- **Г-GTM8.** Черновик строки политики (4.6) — в админку и сид. Дефолт: да.

**Шаг 5 (скидка)**
- **Г1.** Хранить «Стару ціну» (не процент), «−N%» считать. Дефолт: да.
- **Г2.** `oldPrice ≤ price` после смены цены в KeyCRM: скидку скрыть, значение не стирать, подсказка в админке. Дефолт: да.
- **Г3.** «Акції»/фильтр через скрытое поле `onSale` (хук) — ещё одно поле модели. Дефолт: да.
- **Г4.** Prom: `oldprice` через API (30 дней, повтор раз в 25 дней). Или `discount` с датами до 45 дней. Или скидку на
  Prom не слать, только фид. Дефолт: `oldprice` + повтор.
- **Г5.** `discountPercent` — перенести в `oldPrice` и удалить колонку в той же миграции. Дефолт: да.

---

## Продолжение 18.12 — по решениям владельца

Коммиты: `66f0a27` (В2), `fe68400` (В3), `4a2be01` (В5), `6c60a17` (GTM). Пуша нет.

### В2, В3, В5 — сделано
- **В2.** `scripts/seed.ts`: ФОП в сиде — пустые строки вместо `[ПІБ]`/`[ЄДРПОУ]`/`[адреса]`.
- **В3.** Корневой `/catalog`: ссылка карточки категории несёт фильтр «Авто» из адреса — `?brand=`/`&model=`
  (`railCategoryHref`, `src/lib/rules/railCounts.ts`, юнит-тест). Несём только марку и модель: счётчик карточки
  считается только по ним. Цена, стан и прочие фильтры его не сужают. Проверено на dev:
  `/catalog?brand=ford` → «Двигуни — 27 деталей» → `/catalog/dvyguny?brand=ford` → чип «Ford», в фильтре
  «Двигуни 27». Скриншоты: `polish2/compare/catalog-brand-ford-1280.png`, `catalog-dvyguny-brand-ford-1280.png`.
- **В5.** `scripts/seed/legal/oferta.md:7` — формулировка из отчёта. На прод — `seed:legal` после деплоя (владелец).

### GTM — сделано
- **Поле.** `settings.gtmId` (вкладка «Аналітика», «ID контейнера GTM»). Формат `GTM-` + 4–12 латинских букв/цифр,
  при сохранении trim + верхний регистр; иначе ошибка «Формат: GTM-XXXXXXX…». Правило — `src/lib/gtm/id.ts` + тест
  (в т. ч. ID GA4 `G-…` и попытка вставить скрипт — отказ). Миграция `20261218_163111_settings_gtm_id` (одна колонка),
  применена локально. DEV_CONTEXT §2 «Аналитика», §4 settings.
- **Подключение.** `src/components/GoogleTagManager.tsx`: `next/script` (`afterInteractive`) + официальный сниппет и
  `<noscript>`-iframe, без зависимости. ID — из `getSettings()` в `[locale]/layout.tsx`, cookie и headers не читаются.
  Пустое или неверное поле → компонент ничего не рендерит.
- **dataLayer** (`src/lib/analytics.ts`, по 4.1):
  - все ecommerce-события — в объекте `ecommerce`, перед каждым — `{ ecommerce: null }`;
  - `item_id` = артикул везде, включая подсказки поиска (`Suggestion.sku`);
  - `item_category` = название категории: в карточку (`ProductCardData.category`), в строку корзины
    (`CartItem.category`, необязательное; у старых корзин в localStorage его нет — событие уйдёт без категории);
  - `item_variant` = модель, currency UAH;
  - `search`/`view_search_results` — без `ecommerce`.
- **generate_lead.** Формы: футер, шапка, «Контакти», пустой поиск, СТО, паливна, викуп, пригін; `lead_source` = форма.
  Вакансии — нет. Сервер отвечает `{ ok: true, counted: false }` на ловушку для ботов и повтор в окне дублей — тогда
  события нет. Тесты лидов обновлены под этот ответ.
- **CSP** (`next.config.ts`, Report-Only и `'unsafe-eval'` не трогал — сессия 3):
  - script — `www.googletagmanager.com`, `tagmanager.google.com`, `connect.facebook.net`;
  - style — GTM, предпросмотр, `fonts.googleapis.com`;
  - font — `fonts.gstatic.com`;
  - connect — GTM, `*.google-analytics.com`, `*.google.com`, `www.facebook.com`;
  - frame — GTM (noscript);
  - img — без изменений (`https:`).
- **Политика.** `scripts/seed/legal/polityka-konfidentsiinosti.md` — абзац из отчёта (GTM, GA4, піксель Meta, ссылки
  отказа). На прод — `seed:legal` (владелец).
- **Баннер** — не делался (Г-GTM7).

**Проверка (план 4.8).**
- Quality без build зелёный: `lint` (0 ошибок, 3 старых предупреждения), `typecheck`, `test` (129 файлов,
  1076 тестов), `tokens:check`, `check:literals`, `check:container`, `check:migrations`, `check:env`.
  `generate:types` один раз упал на exit 13 («unsettled top-level await» в CLI Payload), повтор — зелёный.
- Прод-образ `web` собран из `git archive HEAD` один раз (из 3 разрешённых). Стенд на копии базы
  (`TEMPLATE dlsauto`, после проверки удалена). Playwright: главная → каталог → товар → «В кошик» → корзина →
  «Оформити» → чекаут (самовывоз, при отриманні) → заказ. Логи — `docs/stages/polish2/gtm-run-{empty,set}.json`.
  Внешние запросы перехватывались и обрывались.
  - **Пусто:** `gtm.js`/`ns.html` в HTML — 0 на всех страницах. Запросов к googletagmanager / google-analytics /
    facebook — 0. dataLayer: `view_item` → `add_to_cart` → `view_cart` → `begin_checkout` → `add_shipping_info` →
    `purchase` (`transaction_id` DLS-100013), каждому предшествует `{ecommerce:null}`, `item_id` = артикул,
    `item_category` есть.
  - **`GTM-TEST123`:** ровно один запрос `gtm.js?id=GTM-TEST123`, первый элемент dataLayer — `gtm.js`, далее та же
    цепочка (`purchase` DLS-100014). Сообщений CSP в консоли — 0.
  - Ошибки 500 в консоли — фото: медиа в стенд не монтировались (`File … missing on the disk`), к GTM не относятся.
  - Во втором прогоне в корзину попала FR06-0040: FR06-0017 после первого заказа в резерве, кнопка «В кошик» нашла
    карточку из рекомендаций.
  - **generate_lead** (футер «Замовити дзвінок» на `/contacts`): первая заявка → `{event:'generate_lead',
    lead_source:'footer'}`; тот же номер повторно → события нет.
- **Владелец на проде:** вписать ID контейнера в Налаштування → «Аналітика», Tag Assistant → предпросмотр →
  «в кошик → оформити → замовлення» и «Замовити дзвінок». Теги GA4/пикселя — на нужных событиях; GA4 «У реальному
  часі»; Meta Events Manager «Тестові події». В GTM: ecommerce-данные GA4 брать из dataLayer (`ecommerce`),
  `generate_lead` — Custom Event + переменная `lead_source`. Без «Користувацька змінна JavaScript» (CSP, см. 4.2).

### Скидка «Стара ціна» — не начата
Остановился после GTM, как разрешено промптом (контекст сессии). Решения по скидке (Г1–Г3, Г5 — дефолт;
Г4 — на Prom только `price`; StrikethroughPrice + `check:seo`; FEEDS_MAPPING:50; проверки) — в силе для
следующей сессии. Подготовлено к ней: места `discountPercent` — таблица 5.1; цену KeyCRM пишет `payload.update`
(`src/lib/keycrm/prices.ts:216`) — хук `onSale` сработает, тест — по нему.

## Скидка — реализация (18.12, `STAGE_POLISH_2_DISCOUNT_PROMPT.md`)

Коммиты: `fcfbcff` — модель, миграция, витрина и данные (колонка удаляется, поэтому всё, что её читало, переведено
в том же коммите, иначе не собирается — шаг 2 по коду вошёл сюда); `e5867ae` — schema.org, `check:seo`, документы
фидов; третий — снимки и отчёт.

### Шаг 1. Модель и админка — сделано
- `products.oldPrice` — «Стара ціна», число ≥ 1, рядом с ценой; access как у обычных полей (у связанных с KeyCRM
  тоже редактируется). `products.onSale` — скрытое, считает хук `beforeChange` (`onSaleForWrite`: входящие
  значения, остальное из сохранённого документа).
- Миграция `20261218_175813_discount_old_price`: `old_price = round(price / (1 − d/100))` для `0 < d < 100`,
  `on_sale` по факту, затем `DROP discount_percent`; down — обратно в процент. Локально: 0 акционных из 1405.
- Ошибка «Стара ціна має бути більшою за ціну.» — валидатор поля (`validateOldPrice`); значение, равное
  `previousValue` (в базе / начальное в форме), проходит при любой цене. Дробное — «Стара ціна — ціле число
  гривень.» (целые гривны из промпта).
- Подсказка под полем (`OldPriceHint`): «Стара ціна не більша за поточну — знижка не показується.»
- Пути записи цены (греп): круг KeyCRM (`src/lib/keycrm/prices.ts`), `prom:sync`, импорт таблицы
  (`product-import/create.ts`), импорт Prom (`integrations/prom/create.ts`), сид, админка — все через
  `payload.create/update`. Сырые `UPDATE products` (`reserve.ts`, `keycrm/db.ts`, `relink.ts`, `checks.ts`,
  `new-products.ts`) цену не трогают — подтверждено.
- Тесты: `src/lib/rules/discount.test.ts` — правило ошибки, «−N%», `onSale` на записи только цены / только старой
  цены / создании, проводка хука и валидатора в коллекции `Products`.
- Живая проверка Payload Local API на локальной базе (разовый скрипт, не в репо), товар FR06-0003:
  цена 7000 «как KeyCRM» при старой 6986 → OK, `onSale=false`; сохранение `warrantyDays` → OK; правка старой на
  6500 ≤ цены → ошибка; цена назад 5589 → `onSale=true`. После проверки товар возвращён без скидки.
- DEV_CONTEXT v1.39: §4 (products), §5 «Скидка»; также строка «Акції» в PROJECT_CONTEXT и грабля в CLAUDE.md
  (имя поля).

### Шаг 2. Витрина — сделано
- «−N%» = `discountPercent(price, oldPrice)`, зачёркнутая = `oldPrice`, только при `onSale` и для открытого
  товара: карточка, страница товара и липкая панель, быстрый просмотр, подъём карточек в каруселях; «Акції»
  (`getHasPromo`) и `?promo=1` — `onSale = true`; `/ui` и демо сида — старые цены с тем же процентом
  (80000 → −10%, 2353 → −15%, 5625 → −20%).
- Снимки до/после — `docs/stages/polish2/discount/` (FR06-0003: до — `discountPercent=20`, после — тот же товар
  после миграции, `oldPrice=6986`; dev-сервер, 390 и 1280): карточка, страница товара, липкая панель, быстрый
  просмотр. Пиксельная сверка: панель 1280 — 0 px; карточка/страница — 14–60 px в строке «В наявності»
  (пульсирующая точка; после↔после столько же); быстрый просмотр 390 — 4654 px (после↔после столько же);
  быстрый просмотр 1280 — разница по фото и сглаживанию, строка цены при 3× совпадает (размер, место, цвет,
  «−20%»); панель 390 — цены в обоих кадрах закрыты dev-индикатором Next, дополнительно `bar-390-after-clean.png`
  без индикатора. Быстрый просмотр и панель в headless dev выставлены принудительно (грабля CLAUDE.md).

### Шаг 3. Фиды и разметка — сделано
- Фиды Prom (`<oldprice>`) и Google (`price` = старая, `sale_price` = текущая) — из `oldPrice` через общий
  `oldPrice()` (`src/lib/feeds/product.ts`); тест «старая ≤ цены — скидки нет».
- schema.org: `Offer.priceSpecification` `UnitPriceSpecification` / `StrikethroughPrice` = `oldPrice` там же, где
  сайт показывает зачёркнутую (on sale + в наличии); у `Offer.price` priceType нет. Тест в `jsonld.test.ts`.
- `check:seo`: форма StrikethroughPrice (тип, priceType, цена выше `offers.price`, валюта), отсутствие priceType у
  Offer, и сверка «зачёркнутая на странице ⇔ StrikethroughPrice в JSON-LD».
- Передача цены на Prom не менялась (`{id, price}`); DEV_CONTEXT §6 — «зачёркнутой цены на Prom нет — решение
  владельца 18.12»; `FEEDS_MAPPING.md` строки `<price>`/`<oldprice>`/`g:price`/`g:sale_price` поправлены.

### Проверка
- `pnpm quality` без build: generate:types, lint (0 ошибок, 3 старых предупреждения), typecheck, test
  (130 файлов, 1089 тестов), tokens:check, check:literals, check:container, check:migrations, check:env — зелёные.
- Сборка одна: прод-образ `web` из коммита `e5867ae` (`git archive | docker build`, локальный `pnpm build` в этом
  контейнере падает по памяти), стенд на копии локальной базы с акционным FR06-0003. `check:seo`: 1344 страницы,
  карта сайта 1344/1344; по скидке нарушений нет, у FR06-0003 StrikethroughPrice 6986 и зачёркнутая на странице.
  Скрипт красный по давним пунктам локальной базы: 1179 «description lacks the sku» и 60 групп одинаковых
  description — шаблоны SEO C1 локально не применены (`apply:seo-c1`), к скидке не относится. Стенд, копия базы и
  образ удалены.

### Проверить руками (владелец, stage)
- Админка: товар → «Стара ціна» выше цены → карточка, товар, быстрый просмотр, «Акції» в меню; старая ≤ цены →
  ошибка при сохранении; у товара, связанного с KeyCRM, поле редактируется.
- После круга цен KeyCRM, поднявшего цену выше старой: товар сохраняется, скидка пропала, подсказка в админке.
- Google Rich Results Test по акционному товару — StrikethroughPrice.
