# Аудит перед сдачей клиенту — отчёт (18.12.2026)

Промпт: `docs/stages/STAGE_PRE_HANDOVER_AUDIT_PROMPT.md`. Режим: только чтение `docs/` и кода, код не менялся, ничего не запускалось (dev-сервер, сборка, БД, прод — нет). Статус CI не смотрел: `gh` в devcontainer нет.

Оговорки:
- `CHAT_CONTEXT.md` (§11, договор) ведётся вне репозитория — обязательность «по договору» по нему **не знаю**. В репо из договора процитировано только: «Інтеграція з KeyCRM для передачі замовлень, отримання цін і залишків» и «GA4 і GTM, відстеження».
- Версия прода на момент аудита в документах не была записана; по факту владельца 19.12 — `bd3b781` (см. раздел выше).
- Ключевые выводы части 1 перепроверены выборочно по коду (банеры, реестр блоков, `contacts/page.tsx`, `disableBulkEdit`, `promRating`/`completeness`/`needsTranslation`); остальное — по сводным таблицам ниже, со ссылками на файлы.

## Факты владельца 19.12 (заменяют выводы ниже, где расходятся)

- На прод выложено: Доводка 1, Доводка 2 (скидка «Стара ціна» — с миграцией, дамп перед ней 18.12 21:06), «Адмінка простіше», группы фида Prom; версия прода — `bd3b781`.
- Заказ сайт → KeyCRM на проде проверен 18.12 (доставка Нова пошта). Заказ с Delivery на проде — не проверялся.
- Resend на проде не задан — решение владельца: уведомления только в Telegram. Письма покупателю и менеджеру не отправляются.
- Rich Results Test — после открытия индексации.

Поэтому в таблицах ниже устарели пометки «не выложено» (Доводка 1/2, «Адмінка простіше», «Фід Prom: групи», С1б), «Resend — не знаю» и «живого заказа на проде нет». Последствия правок по части 1 — `STAGE_ADMIN_DEAD_REPORT.md`.

## Сводка

### Часть 1. Инструкция ↔ код — расхождения
1. **Банери над шапкой не выводятся вообще** (гл. 01, 03, 11 обещают). Коллекцию `banners` сайт не читает: есть только `src/payload/collections/Banners.ts` и тег ревалидации. Поле «Сезон», даты, «Можна закрити» — мёртвые.
2. **Сторінки → «Контакти» ни на что не влияет**: `contacts/page.tsx` не зовёт `getPage`, страница — из Settings/PickupPoints и текста в коде; блока `contactsBlock` нет в `BlockRenderer`.
3. **«Додати блок» предлагает «Послуги», «Контакти», «Текст»** — рендера нет (`richText` работает только как единственный блок юр. страницы).
4. **«Порожній блок не показується»** — неверно для `AboutHero`, `PartPath`, `ReviewsBlock`.
5. **SEO-шаблон «Статична сторінка»** не действует на `/contacts` и `/vacancies` (заголовки в коде).
6. **Отзыв «прочитайте текст і фото»** — форма сайта фото не принимает.
7. **Заказ «лише для перегляду»** — так только для менеджера; администратор может править (`Orders.access.update: isAdmin`).
8. **«Наклейку разом не можна»** — `disableBulkEdit` нет, стандартное массовое редактирование Payload, вероятно, позволяет (в UI не проверено).
9. Мелочи: Prom «файл» vs подсказка «за посиланням» на «Фідах»; ссылка блока Telegram берётся сперва из «Соцмереж»; «без Розташування не збережеться» не действует для товаров «на перевірці»; в гл. 07 заглушка «[уточнити]».
10. **Мёртвые поля вне инструкции**: `hero.eyebrow`, `hero.variant` A (пусто — новый блок первого экрана пустой), `categoriesBlock.variant` B, `newArrivals.pinned`, `partPath.steps[].image`; Settings: `promRating`, `promReviewsCount`, `marketplaces.avtopro`, `socials.viber`, `delivery.paymentNote`, `keycrmBaseUrl`, `phones[1+]`; Products: `completeness`, `needsTranslation`, `isOriginal` (только фид Google); Categories: `description`; PickupPoints: `mapCoords`, `phone` (только JSON-LD); сезоны «Геловін»/«Великдень» без отмеченных товаров на сайте не видны.

### Часть 2. ROADMAP — не сделано (оценка CC, зависимость от клиента)
- Этап 10 «Безпека» — ~2 сессии, нет (решение владельца: до открытия).
- Telegram менеджеру о сбоях KeyCRM (заказ не передан, расхождения сверки) — ~2–3 ч, нет; бажано до сдачи.
- Команда снятия `price_from` с 74 карточек — ~1 ч, да (клиент сначала правит Prom).
- Перенос характеристик в `specValues` (39 дисков/шин без «Альтернатив») — ~1 сессия, нет.
- Д2 (promId нового объявления Prom) ~1–2 ч; группы Prom для 4 моделей ~0,5 ч — да.
- Автобэкапы R2 — ~0,5 сессии, да (R2 и роли).
- Мониторинг (этап 11) — ~0,5–1 сессия, нужна согласованная зависимость.
- Банери (часть 1, п. 1) — в ROADMAP не значится; оценку не давали, в экспорте банер не нарисован — нужен вопрос владельцу.
- Можно не делать до сдачи: этап 9, полная `/ru`, «Популярне», WhatsApp, фильтр без фото, автопередача 26.5 и др. — таблица ниже.

### Часть 2. Код есть, в живой цепочке не проверено
- ~~Выкладка Доводки 1/2, «Адмінки простіше», «Фід Prom: групи»~~ — выложено (владелец 19.12, `bd3b781`).
- GTM/GA4 (договор): нужен ID контейнера клиента, затем Tag Assistant / Realtime — владелец + клиент.
- Заказ сайта на проде → KeyCRM — проверен 18.12 (Нова пошта); заказ с Delivery — не проверен, владелец.
- Telegram на проде: нет записи `telegram:test`, заявка с фото и отзыв не прогонялись.
- Resend на проде не задан — решение владельца (только Telegram); monoPay — мерчанта нет.
- Проба фида Prom на новых деталях; Rich Results Test — после открытия (владелец 19.12).
- Визуально на проде: аналитика, роль менеджера, сезон «Новий рік», чекаут, поиск, юр. тексты.

### Часть 3. Сезоны в экспорте
Нарисованы только наклейки на карточке (тыква / шапка / паска; плюс подсолнух, колесо, «BLACK FRIDAY» без подписи праздника), тыква на странице товара и летучие мыши на главной (Геловін: 18 шт., взмах 0.32s, разлёт 3.8–5.4 с один раз при загрузке, без reduced-motion). Снега, банера, переключателя сезона в экспорте нет. В коде: три наклейки — есть (по флагу `seasonalDecor`, не по позиции); шапка и паска на странице товара — достроены (в экспорте только тыква); мышей нет (DEV_CONTEXT §5: не делаются); снег — есть, сверх экспорта, по решению владельца; подсолнух/колесо/Black Friday — нет.

---

## Часть 1a — аудит руководства клиента (docs/client/guide 01–11 + IMPORT_GUIDE) против кода

Только чтение. Ссылки: файл:поле/функция. ✅ совпадает · ⚠ код делает меньше/иначе · ❓ не подтвердил.

Общая оговорка: всё про KeyCRM, цены, Telegram работает только при включённых env (`KEYCRM_ENABLED`, `PRICE_FROM_KEYCRM`, `PROM_PRICE_PUSH`, `TELEGRAM_BOT_TOKEN/CHAT_ID`). В `.env.example` и `deploy/dokploy/*.compose.yml` по умолчанию `false`; значения на проде в репо не видны.

### 01 — Як усе влаштовано

| Утвердження | Код | Вердикт |
|---|---|---|
| Залишок змінили в KeyCRM — сайт оновлюється одразу | `src/app/api/webhooks/keycrm/stock/[secret]/route.ts` → `revalidateNow(stockTags(...))` | ✅ (если вебхук настроен) |
| Залишок 0 → «Продано»; резерв → «Заброньовано» | `src/lib/rules/availability.ts:availability`, `AVAILABILITY_LABEL` | ✅ |
| Залишок 0 → на Prom «Немає в наявності» | `src/lib/feeds/prom.ts` (`available: a==='in_stock'`) — только для новых деталей в YML-фиде; для старых — связка KeyCRM↔Prom вне кода | ❓ |
| Ціна з KeyCRM («Вартість»), на сайті й Prom до 20 хв | `src/worker/keycrm-prices.ts` (страница /offers раз в 20 с, круг ≈29 стр ≈10 мин), `src/worker/index.ts:tickPricePush` (10 с), `src/lib/prices/config.ts` | ✅ на проде флаги включены 18.12 (ROADMAP «Ціна з KeyCRM», DEPLOY §20.19; проба ACT06-0001 — ≈9 мин) |
| Понад 50 цін — сайт чекає підтвердження | `src/lib/keycrm/prices.ts:PRICE_PAUSE_LIMIT = 50`, `price-pause.ts` | ✅ (за флагом) |
| Нові деталі — імпорт/вручну, далі файлом у KeyCRM і Prom | `Products.ts` beforeChange (`lifecycle='draft'`), `KeycrmPathB.tsx`, `FeedsClient.tsx` | ✅ |
| Замовлення сайт сам передає в KeyCRM + Telegram | `checkout/actions.ts` → `enqueueTelegram`; worker `KEYCRM_ORDER_SYNC_MS=60s` | ✅ |
| Статус з KeyCRM видно в адмінці | `api/webhooks/keycrm/order/route.ts`, `Orders.status` «Статус (з KeyCRM)» | ✅ |
| Тексти, фото, сторінки, **банери** — видно одразу після збереження | `payload.config.ts:withRevalidate` + `revalidate.ts:safeRevalidate({expire:0})`; банеры — см. ⚠ | ⚠ банеры на сайте не выводятся вообще (см. 03) |
| Правило 5: не вмикати «Авто-створення» в KeyCRM | сайт карточек в KeyCRM не создаёт: `src/worker/keycrm-no-create.test.ts` | ✅ (сама настройка KeyCRM — вне кода) |
| Понад 50 цін — повідомлення в Telegram-чат замовлень | `integrations/telegram/messages.ts:271` «Змінилося N цін у KeyCRM — підтвердіть»; один `TELEGRAM_CHAT_ID` | ✅ |
| Кнопка «Застосувати ціни з KeyCRM» | `PricePauseClient.tsx:99`, `PricePause.ts` endpoint `/apply` | ✅ |
| Сайт і KeyCRM знаходять товар за артикулом | `integrations/keycrm/new-products.ts:classifyOffers`, `lib/keycrm/relink.ts` | ✅ |
| Видалили картку й завантажили знову — сайт знайде за 30 хв, залишок вносити вручну | `relink.ts` в `runKeycrmReconcile` (30 мин, `src/worker/index.ts:KEYCRM_RECONCILE_MS`), начальный остаток не пишется | ✅ |
| Замовлення з Prom/телефонні — лише в KeyCRM | order webhook: неизвестный заказ → 2xx без записи (`order/route.ts` docstring) | ✅ |

### 02 — Налаштування

| Утвердження | Код | Вердикт |
|---|---|---|
| Контент → Налаштування, зберігає лише адмін | `globals/Settings.ts` `access.update: isAdmin`, `group: GROUP.content` | ✅ |
| Графік — Довідники → Пункти видачі, лише адмін | `PickupPoints.ts` access create/update/delete `isAdmin`, `GROUP.refs` | ✅ |
| Вкладки «Контакти», «Маркетплейси», «Замовлення», «ФОП», «Аналітика», «Сезон» | `Settings.ts` tabs | ✅ |
| «Телефони», кнопка «Додати Телефон» | `phones` labels.singular «Телефон» + uk `addLabel: 'Додати {{label}}'` | ✅ |
| «Месенджери» → «Telegram (посилання)», «Viber (посилання)»; порожнє — іконки немає (шапка, меню, «Контакти») | `Header.tsx:105–122`, `MegaMenu.tsx:849–852`, `contacts/page.tsx:83–106` (`socialHref`) | ✅ (ещё футер `Footer.tsx:220`) |
| «Підписи каналів» — можна не заповнювати | `contacts/page.tsx:CHANNEL_TEXT` fallback | ✅ |
| «Напис у шапці» — можна не заповнювати | `Header.tsx: dispatchNote = DEFAULT_DISPATCH_NOTE` | ✅ |
| «Показувати перемикач мови» | `showLanguageSwitcher` → `Header.tsx:388`, `MegaMenu.tsx` | ✅ |
| «Соцмережі» — можна не заповнювати | `socials` group | ✅ |
| Маркетплейси: «Рейтинг на Prom», «К-сть відгуків на Prom», Prom.ua/avto.pro/OLX | `promRating`, `promReviewsCount`, `marketplaces.*` | ✅ |
| Замовлення: мін. замовлення, відправка до (год), тексти «Доставка/Приймаємо», способи оплати, пошта для листів | `minOrder`, `dispatchCutoffHour`, `delivery.*`, `payment.*`, `notifyEmail` | ✅ |
| ФОП: «Назва / ПІБ», «ЄДРПОУ / ІПН», «Адреса» — внизу оферти | `fop.*`; `[...slug]/page.tsx:ofertaRequisites` (только slug `oferta`), `lib/legal/requisites.ts` | ✅ |
| GTM: порожньо — аналітика вимкнена; GA/Meta — в GTM | `layout.tsx:103 <GoogleTagManager id={normalizeGtmId(...)}>` | ✅ |
| GTM з помилкою — поле не збережеться | `lib/gtm/id.ts:validateGtmId` | ✅ (регистр/пробелы прощаются: `normalizeGtmId`) |
| Графік: рядки дні + «Відкриття (ГГ:ХХ)» / «Закриття (ГГ:ХХ)»; день поза рядками — вихідний; порожньо — «графік уточнюється» | `PickupPoints.schedule`, `lib/schedule.ts:UNCONFIRMED` | ✅ |
| Поле «— Українська», перемикач «Локалізація» | `@payloadcms/ui FieldLabel` («— » + label локали), uk `general:locale = 'Локалізація'`; locales в `payload.config.ts` | ✅ |
| Telegram з «Месенджери» потрібен блоку «DLSAuto у Telegram»: без нього блок не показується | `lib/telegram-block.ts:telegramChannelLink` = `socials.telegram ?? messengers.telegram` | ⚠ ссылка берётся сначала из «Соцмережі → Telegram»; при пустых «Месенджери» блок показывается, если заполнены «Соцмережі» |
| Зміни видно одразу | `globalRevalidate(TAG.settings)` | ✅ |

### 03 — Сторінки і контент

| Утвердження | Код | Вердикт |
|---|---|---|
| Сторінки — лише адмін | `Pages.ts` create/update/delete `isAdmin` | ✅ |
| Сторінки → «Головна», «Про компанію» редагуються блоками | `page.tsx` `getPage('home')`, `[...slug]/page.tsx` → `BlockRenderer` | ✅ |
| Сторінки → **«Контакти»** — змінити тексти й фото | `src/app/(frontend)/[locale]/contacts/page.tsx` не читает `getPage`; блок `contactsBlock` не в `BlockRenderer.REGISTRY` | ⚠ страница /contacts собрана из Settings + PickupPoints + захардкоженного текста; правки документа «Контакти» в «Сторінки» на сайт не попадают |
| Вакансії і Сторінка «Вакансії» в Контент | `Vacancies.ts`, `globals/VacanciesPage.ts` (`GROUP.content`, admin+manager) | ✅ |
| **Банери — смуга з текстом над шапкою**; «На сайті показується перший банер, що підходить за сезоном і датами» | `collections/Banners.ts` есть; в `src/app`, `src/components`, `src/lib/data` нет ни одного чтения коллекции `banners` (grep `'banners'` → только `Banners.ts` и `revalidate.ts:TAG.banners`) | ⚠ баннеры на сайте не рендерятся вообще: ни выбора по сезону/датам, ни крестика «Можна закрити» |
| Медіа — фото й відео | `Media.ts` mimeTypes `image/*`, `video/mp4` | ✅ |
| Блок розгортається, назва «Перший екран» | `blocks/index.ts` hero `labels.singular 'Перший екран'` | ✅ |
| Порядок — перетягуванням; «Додати Блок» | `Pages.layout` labels singular «Блок» | ✅ |
| Новий блок — вибрати вид | `blocks/index.ts:pageBlocks` | ⚠ в списке есть виды без компонента на сайте: «Послуги» (`services`), «Контакти» (`contactsBlock`), «Текстовий блок» вне юр. страниц — `BlockRenderer.BlockPlaceholder` в проде отдаёт `null` |
| Вакансія: «Створити» → поля → «Опубліковано» → «Зберегти» | `Vacancies.ts`, `fields/index.ts:publishedField` | ✅ |
| Поля вакансії: «Назва» обов'язк., «Напрям», «Досвід роботи», «Зарплата», «Формат роботи» (з нового рядка), «Опис» (заголовок+пункти), «Адреса сторінки» складеться сама | `Vacancies.ts`, `slugField` beforeValidate | ✅ |
| Банер: «Текст» обов'язк., «Посилання (необов'язково)», «Вигляд» обов'язк., «Сезон» «Будь-який»/свято, «Показувати з/до», «Можна закрити» | `Banners.ts` (лейбл «Посилання (необовʼязково)») | ✅ поля есть / ⚠ эффекта на сайте нет (см. выше) |
| Медіа: «Підпис до фото» — обов'язково | `Media.ts alt required` | ✅ |
| Блок Telegram: тексти вже заповнені | `blocks/index.ts:TELEGRAM_DEFAULTS` (uk default) | ✅ |
| Блок Telegram: посилання з «Месенджери → Telegram»; порожнє — не показується | `telegramChannelLink` | ⚠ см. 02: сначала «Соцмережі → Telegram» |
| Юр. тексти змінює розробник | процесс; технически это `pages` (richText), правит любой админ | ✅ (процесс) |
| Порожній блок не показується — так можна сховати | `BlockRenderer.tsx`; большинство блоков `return null`, но `AboutHero.tsx`, `PartPath.tsx`, `ReviewsBlock.tsx` без проверки на пустоту | ⚠ «Перший екран «Про компанію»», «Шлях деталі», «Відгуки» рендерятся и пустыми — так их не спрятать |
| Вакансія/банер без «Опубліковано» не видно | `lib/data/index.ts` vacancies `published: true`; `publishedOrStaff` | ✅ вакансии / (банеры не выводятся вовсе) |
| Зміни видно одразу | `withRevalidate(Pages, TAG.pages, pageTag)` | ✅ |

### 04 — Товари і категорії

| Утвердження | Код | Вердикт |
|---|---|---|
| Щоденне → Товари; пошук над списком; «Фільтри» | `Products.ts` `GROUP.daily`, `listSearchableFields: sku,name,oemNormalized,crossNormalized`; uk `filters: 'Фільтри'` | ✅ |
| Категорії — лише адмін | `Categories.ts` create/update/delete `isAdmin` | ✅ |
| Категорію ставить сайт за типом | `Products.ts` beforeValidate (`pt.category`), поле `category` readOnly | ✅ |
| Створений вручну — чернетка, «Опублікувати» в картці | beforeChange: `req.user → lifecycle='draft'`; `PublishControls.tsx:98` | ✅ |
| «Артикул» обов'язк.; для нового можна не заповнювати — видасть сайт | beforeValidate `operation==='create' && !data.sku` → `formatSku(...)`; но поле `required: true` | ❓ серверный хук заполняет, но не проверял, не заблокирует ли форма админки пустое required-поле до сервера (нужна ручная проверка) |
| «Назва» обов'язк. | `name required` | ✅ |
| «Тип деталі» обов'язк.; «Розташування» обов'язк. для частини типів | `partType required`; hook бросает ошибку при `lr/fb/seat` | ✅ (исключение: товар с «На перевірці (імпорт)» сохраняется без стороны) |
| «Модель (покоління)», «Також підходить на моделі», «OEM-номери», «Крос-номери / замінники» | лейблы совпадают | ✅ |
| «Стан» обов'язк.; «Опис стану» обов'язк., «Без зауважень» | `conditionLabel required`, `conditionText required` | ✅ |
| «Фото та відео» — перше головне, перетягування, mp4 останнім; «Фото дефектів» необов'язк. | `photos` description; `defectPhotos` не required | ✅ |
| «Ціна, ₴» — для пов'язаного з KeyCRM лише читання | `price.access.update` = `!(isPriceFromKeycrm() && keycrmOfferId)` | ✅ на проде `PRICE_FROM_KEYCRM` включён 18.12 (DEPLOY §20.19); без флага цена редактируема |
| «Стара ціна» — ціле число, необов'язк. | `oldPrice`, `rules/discount.ts:validateOldPrice` | ✅ |
| «Доступно, шт», «У резерві, шт» — з KeyCRM | `quantity`, `inReserve` descriptions; stock webhook | ✅ |
| «Гарантія, днів» — 0 якщо немає | `warrantyDays` | ✅ |
| «Статус»: «В наявності», «Продано», «Прихований» | `status` options | ✅ |
| «Акційна (бігуча рамка)», «Святкова наклейка» | `featured`, `seasonalDecor` (sidebar) | ✅ |
| «Опис» + «Показувати ручний опис на сайті» — авто-опис + ваш текст під ним | `showDescription`, `lib/description.ts:showManualDescription`, `auto-description.ts` | ✅ |
| Автоматичні: «Дата надходження», «Продано (дата)», «Публікація нового товару», «Не передано в KeyCRM», «Партія імпорту» | `receivedAtOnCreate`, `soldAt` hook, `lifecycle`/`keycrmIssue`/`importBatch` readOnly | ✅ («Дата надходження» при этом редактируема вручную) |
| Знижка: «−N%», перекреслена ціна, пункт меню «Акції» | `discount.ts:isOnSale`, `MegaMenu.tsx:697` (`hasPromo`), `data/index.ts:getHasPromo` | ✅ |
| Знижка лише якщо стара ≥1% більша; інакше підказка «Знижка не показується…», значення зберігається | `discount.ts:OLD_PRICE_HINT`, `showOldPriceHint`, `validateOldPrice` (неизменённое значение проходит) | ✅ (при ручном вводе старая ≤ текущей — ошибка, не сохраняется) |
| «На перевірці (імпорт)» — «Причини перевірки», зняти позначку | `needsReview`, `reviewReasons` | ✅ |
| Новий опублікований — на сайті лише коли в KeyCRM із залишком | `availability.ts:PUBLIC_LIFECYCLES`, `stock-rule.ts:openDecision` | ✅ |
| Зміни видно одразу | `withRevalidate(Products, TAG.products, productTag)` | ✅ |

### 05 — Імпорт товарів (+ IMPORT_GUIDE.md)

| Утвердження | Код | Вердикт |
|---|---|---|
| Пункт меню внизу, під «Аналітика»; адмін і менеджер | `payload.config.ts afterNavLinks` (Analytics, затем Import); `lib/product-import/access.ts:canSeeProductImport` | ✅ |
| «Завантажити шаблон»; лист «Як заповнювати»; * — обов'язкові; списки модель/стан/оригінал/місце | `ImportClient.tsx:237`; `template.ts` (`' *'`, dataValidation lists: models, conditions, pickupPoints, originals) | ✅ |
| «Артикул» для нових не заповнювати; «Папка з фото» | `columns.ts`, `parse.ts:parseRow` (`bad_sku`, `template_code`) | ✅ |
| Головне фото — перше за порядком (натуральне 1,2,10); «0_» | `folders.ts` natural order | ✅ |
| Підпапка «дефекти» | `folders.ts`, `analyze.ts:370` | ✅ |
| ZIP, RAR/7z не приймаються; HEIC не приймається | `sniff.ts` (rar/7z/heic отвергаются) | ✅ |
| До трьох ZIP | `limits.ts: archivesPerBatch: 3` | ✅ |
| «Почати імпорт»; обрив — «Продовжити» і той самий файл | `ImportClient.tsx:251,393`, `upload.ts:73` | ✅ |
| Звіт: помилки/попередження/головне фото; «Можливо, вже імпортовано в партії від …» — створиться лише позначений | `analyze.ts:665`, `ImportClient.tsx:868` | ✅ |
| «Створити чернетки» / «Застосувати оновлення» | `ImportClient.tsx:848,855` | ✅ |
| Фото кілька хвилин, хід в «Історії імпортів» | `ImportClient.tsx:290`, worker `tickImportPhotos` 5 с | ✅ |
| «Товари партії» → «Опублікувати вибрані» (фото оброблені) | `ImportClient.tsx:710`, `PublishingCards.tsx:180`, `publish.ts:publishCheck` | ✅ |
| Після публікації на сайті ще не видно | `availability.ts` (`awaiting_keycrm` → hidden) | ✅ |
| Оновлення «Таблицею-результат»: рядки з артикулом — оновлення; порожня клітинка не стирає; фото, залишок, артикул не змінюються | `parse.ts` docstring Р43, `quantity_ignored`, `photos_ignored`; `create.ts:updateRow` | ✅ (цена обновляется, если не `PRICE_FROM_KEYCRM`) |
| «Рядки з помилками» — окремий файл | `ImportClient.tsx:700` | ✅ |
| «Не передано в KeyCRM» з причинами: «Немає залишку в KeyCRM», «Розбіжність при звірці», «Залишок на ручній перевірці» | `rules/keycrm-issue.ts:KEYCRM_ISSUE_LABEL`, `PublishingCards.tsx:204` | ✅ |
| Розбіжність: дві картки / архів / регістр (IMPORT_GUIDE: + «вже пов'язана з іншим») → «Повторити» | `integrations/keycrm/new-products.ts:classifyOffers`; кнопка только для `mismatch` (`PublishingCards.tsx:236`) | ✅ (guide/05 не упоминает «уже пов'язана з іншим товаром» — в коде есть) |
| Товар зникає зі списку сам, коли причину усунено | `stock-rule.ts:openDecision` (available>0 → `keycrmIssue: null`) | ✅ для «немає залишку»/«ручна перевірка»; «розбіжність» — только после «Повторити» |
| Імпорт «завис» понад годину — лише адмін | `ImportClient.tsx:389,405` | ✅ |
| «Уперше — не більше 20 рядків» | рекомендация, лимита в коде нет | ✅ (процесс) |

### 06 — Довідники

| Утвердження | Код | Вердикт |
|---|---|---|
| Типи деталей — лише адмін | `PartTypes.ts` create/update/delete `isAdmin` | ✅ |
| Синоніми пошуку — Довідники | `SearchSynonyms.ts` `GROUP.refs`, admin+manager | ✅ |
| Поля типу: «Тип деталі», «Категорія», «Правило сторони», «Габаритна (потрібна передплата)» | лейблы совпадают | ✅ |
| Правило сторони: 5 варіантів | `positionRule` options | ✅ |
| Габаритна: з такою деталлю — лише передплата або повна оплата | `rules/bulky.ts:paymentMethods` (убирает cod; «на рахунок» и карта остаются; передплата — если включена в Settings) | ✅ |
| «Звʼязки «З цим купують»», «Синоніми назви (підказка імпорту)», «Широкий тип…», «Адреса сторінки» — необов'язк. | `relatedTypes`, `aliases`, `broad`, `slugField` | ✅ |
| Тип одразу можна вибирати в товарі | `partType` relationship | ✅ |
| Імпорт впізнає тип за назвою типу і синонімами | `product-import/part-type.ts`, `analyze.ts:160` | ✅ |
| Синонім: «Слово в запиті», «На що замінити» обов'язк. | `term`, `replacement` required | ✅ |
| Увімкніть «Опубліковано»; без нього не працює | `published` (`defaultValue: true`); `lib/data/search.ts:70` фильтр `published` | ✅ (галочка уже включена по умолчанию) |
| Правило «Обовʼязково …» — без «Розташування» не збережеться, в імпорті — на перевірку | `Products.ts` hook (кроме `needsReview`), `part-type.ts` | ✅ |
| «Габаритність (поправка до типу)» в товарі | `bulkyOverride` | ✅ |

### 07 — KeyCRM і Prom («Фіди»)

| Утвердження | Код | Вердикт |
|---|---|---|
| Службове → Фіди; блоки «KeyCRM» (п. «3. Не пов'язані з KeyCRM»), «Prom — посилання» | `globals/Feeds.ts` `GROUP.service`; `FeedsClient.tsx`, `KeycrmPathB.tsx:176` | ✅ |
| «Партія», «Сформувати файл» (спершу звірка), «Завантажити файл» | `KeycrmPathB.tsx:202,220,228` | ✅ |
| У KeyCRM «Оновлювати існуючі» вимкнено | текст шагов `KeycrmPathB.tsx:184` | ✅ (настройка KeyCRM) |
| Сайт сам знайде за 10 хв, запише залишок, покаже | `worker/index.ts:KEYCRM_NEW_PRODUCTS_MS = 10 мин`, `lib/keycrm/new-products.ts` (`initialStockDecision`, `applyStockRows`) | ✅ |
| Адмін: «Звірити з KeyCRM» (лише показує) / «Прив'язати знайдені» | `KeycrmPathB.tsx:251,259`, секция только `isAdmin` | ✅ |
| Prom: «Нові товари з дати» → «Зберегти дату»; «Товарів у фіді» | `FeedsClient.tsx:LinkBox` (279, 252); фильтр по `createdAt` (`prom.ts:promFeedCandidate`) | ✅ |
| Prom: «Завантажити файл» → імпорт файлом у кабінеті | `FeedsClient.tsx:250` (`?download=1`) есть; но шаги на самой странице: «вставте в кабінеті Prom: імпорт за посиланням» (`FeedsClient.tsx:81`) | ⚠ руководство и подсказка на странице расходятся (файл vs. постоянная ссылка); код поддерживает оба |
| Налаштування діалогу імпорту — [уточнити] | заглушка в руководстве | ❓ |
| KeyCRM «Завантажити публікації» раз на добу | вне кода (KeyCRM) | ❓ |
| «Не потрапили у файл: немає групи на Prom — N» | `FeedsClient.tsx:256`, `prom.ts:inPromFeed` | ✅ |
| Група: за типом (двигуни, КПП, мости й редуктори, ПНВТ і форсунки, диски й шини), інакше за моделлю | `integrations/prom/feed-maps.ts:TYPE_PROM_GROUP`, `promGroupFor`; модель — своя, иначе первая «також підходить» (`feedModel`) | ✅ |
| «Файл каталогу», «Файл залишків», «Заміна кодів Prom», «Google…», «Змінити ключ» | `KeycrmCatalogBox`, `KeycrmStocksBox`, `PromCodesBox`, Google card, `rotate` | ✅ (процессное «не для менеджерів» в коде не ограничено — доступно admin+manager) |
| Службове → «Ціни з KeyCRM»; Telegram «Змінилося N цін у KeyCRM — підтвердіть» | `globals/PricePause.ts`, `messages.ts:271` | ✅ (за флагом `PRICE_FROM_KEYCRM`) |
| Службове → «Ціни на Prom», «Статус = Не надіслано», «Остання помилка»; Telegram «Ціна не дійшла на Prom» | `PricePushes.ts` (status `failed` «Не надіслано», `lastError`), `messages.ts:294` | ✅ (за флагом `PROM_PRICE_PUSH`) |
| Старий файл не імпортувати; залишки сайт записує сам, один раз | `KeycrmPathB.tsx` HowItWorks, `initialStockDecision` | ✅ |
| У KeyCRM до назви додано артикул; на сайті й Prom — без | `integrations/keycrm/catalog.ts:keycrmCatalogName` (name + « — » + sku) | ✅ |
| Поки не пов'язано з публікацією Prom, продаж не знімає з Prom | `prom.ts` docstring: фид несёт `available=false` для проданных новых деталей до связки | ❓ зависит от способа: при импорте Prom по ссылке фид сам снимет наличие; при разовой загрузке файла — нет |
| Перевірка: товар на сайті через 10 хв | см. выше + `revalidateFromWorker` | ✅ |

### 08 — Заявки, замовлення, відгуки

| Утвердження | Код | Вердикт |
|---|---|---|
| Telegram: замовлення, заявка (з фото), відгук | `checkout/actions.ts:339`, `leads/actions.ts:117,135`, `reviews/actions.ts:65`; worker `TELEGRAM_SEND_MS` | ✅ |
| Щоденне → Замовлення / Заявки / Відгуки | `GROUP.daily` | ✅ |
| Лист на «Пошта для листів…» | `notifyEmail` в checkout, leads, monopay; (также отзывы `reviews/actions.ts:80`) | ✅ |
| Замовлення в адмінці лише перегляд | `Orders.ts` access `update: isAdmin` | ⚠ менеджер только читает, но админ может править поля заказа вручную |
| «Статус (з KeyCRM)» оновлюється сам | order webhook + `KEYCRM_ORDER_SYNC_MS` | ✅ |
| «Скасувати замовлення» внизу; лише поки не передано; потім «Скасування — у KeyCRM»; деталі повертаються | `Orders.cancel` (ui, последнее поле), `CancelOrderButton.tsx:46`, `lib/order-cancel.ts:cancelOrder` (`restoreLines`, статус «скасовано») | ✅ |
| Заявка: «Тип заявки», ім'я, телефон, повідомлення, товар, фото | `Leads.ts` | ✅ |
| Типи: «Замовити дзвінок», «Запитати про деталь», «СТО», «Викуп авто», «Пригін авто», «Відгук на вакансію» | `Leads.type` options | ✅ |
| Відгук: «Опубліковано (пройшов модерацію)»; видалити лише адмін | `Reviews.published`, `delete: isAdmin` | ✅ |
| «Прочитайте текст і фото» | `reviews/submit.ts:ReviewRecord` — форма сайта фото не принимает | ⚠ у отзывов с сайта фото не бывает; поле «Фото (необовʼязково)» заполняет только сотрудник |
| Поля відгуку: «Автор», «Оцінка (1–5)», «Текст» обов'язк.; «Фото (необовʼязково)», «Товар (необовʼязково)», «Телефон автора (не публікується)» | `Reviews.ts` | ✅ |
| «Передано в KeyCRM»: «Очікує»/«Передано»/«Помилка» + «Помилка передачі в KeyCRM» | `Orders.syncStatus`, `syncError` | ✅ |
| Відгуки з сайту приходять вимкненими | `reviews/submit.ts:185 published:false` | ✅ |
| monoPay: термін «Термін дії рахунку monoPay, годин» → «не оплачено», бронь знята | `Settings.payment.invoiceValidityHours`, `worker/monopay-reconcile.ts`, `order-cancel.ts:expireUnpaidOrder` | ✅ (срабатывает в течение ≤5 мин после истечения) |
| Опублікований відгук видно одразу; скасоване — «скасовано», деталь «В наявності» | `withRevalidate(Reviews)`, `cancelOrder` → `revalidateTag(products)` | ✅ |

### 09 — Аналітика

| Утвердження | Код | Вердикт |
|---|---|---|
| Пункт меню внизу; адмін і менеджер; лише перегляд | `AnalyticsNavLink`, `lib/analytics/access.ts:canSeeAnalytics` | ✅ |
| Періоди «Сьогодні»…«Свій період» | `lib/analytics/period.ts:14–19` | ✅ |
| 4 показники + порівняння з минулим роком | `AnalyticsClient.tsx:21–24,211` | ✅ |
| «Замовлення за статусами»: «Оформлено», «В роботі», «Виконано», «Скасовано» | `lib/analytics/status.ts:STATUS_GROUP_LABEL` | ✅ |
| «Лідери продажів (топ-10)» — категорії, товари, марки, моделі | `AnalyticsClient.tsx:254–280` | ✅ |
| «Таблиці» — «Товари», «Категорії», «Марки та моделі»; «Завантажити CSV» | `AnalyticsClient.tsx:65–67`, `DataTable.tsx:144` | ✅ |
| Продаж = замовлення з сайту зі статусом «Виконано»; Prom/телефонні не потрапляють | `status.ts`, данные только из `orders` | ✅ |
| Категорія/марка/модель — з товару на сьогодні | `lib/analytics/queries.ts:15–17` | ✅ |
| Продаж — на дату оформлення | `status.ts` docstring («sale on its creation date») | ✅ |

### 10 — SEO-шаблони

| Утвердження | Код | Вердикт |
|---|---|---|
| Контент → SEO-шаблони, лише адмін | `globals/Seo.ts` `update: isAdmin`, `GROUP.content` | ✅ |
| Групи «Головна» … «Статична сторінка» | `Seo.ts` collapsible labels | ✅ |
| Підстановки {…}, список у підказці | `Seo.ts:title/desc` description | ✅ |
| «… — заголовок» до 60, «… — опис» до 155 | `templates.ts:TITLE_MAX=60, DESC_MAX=155` | ✅ (лейблы «Проданий товар» → «Продано — …», «Статична сторінка» → «Сторінка — …») |
| «Опис товару (авто)» — одне речення в рядку | `productAutoDescription(Sold)` | ✅ |
| Порожнє поле — типовий текст | `templates.ts:236 pick`, `auto-description.ts:193` | ✅ |
| Одна правка — всі сторінки виду | шаблон общий | ⚠ «Статична сторінка» не действует на /contacts (заголовок захардкожен в `contacts/page.tsx:generateMetadata`) и /vacancies (`dict.metaTitle`) |
| Не прибирайте {sku} | подсказка в `Seo.ts` | ✅ |
| Блок «Для Google (SEO)» в товарі/сторінці переважає | `fields/index.ts:seoFields`; `templates.ts:249,258,346` | ✅ (для документа «Контакти» в «Сторінки» не действует — страница его не читает) |
| Заголовок у вкладці змінюється одразу | `getSeo` tags `TAG.seo` + `globalRevalidate(TAG.seo)` | ✅ |

### 11 — Святкові режими

| Утвердження | Код | Вердикт |
|---|---|---|
| Налаштування → «Сезон» — лише адмін | `Settings.ts` `update: isAdmin` | ✅ |
| «Святкова наклейка» — права колонка | `seasonalDecor` `position: 'sidebar'` | ✅ |
| Банери → поле «Сезон» | `Banners.season` | ⚠ поле есть, но баннеры на сайте не выводятся (см. 03) |
| «Активний сезон»: «Немає», «Геловін», «Новий рік», «Великдень» | `season.current` options | ✅ |
| «Початок»/«Кінець» — вмикає/вимикає сам; «Перемкнути вручну (ігнорувати дати)» | `lib/season.ts:activeSeason` (по дню в Europe/Kyiv, включительно) | ✅ |
| Без дат — діє весь час | `activeSeason` (пустые концы открыты) | ✅ |
| Наклейки: тиква / шапка / паска з писанками | `SeasonSticker.tsx:FILE` | ✅ |
| Наклейка лише поки сезон активний; позначки лишаються | `useStickerSeason` | ✅ |
| Сніг лише «Новий рік», на всіх сторінках | `SeasonProvider.tsx` в `[locale]/layout.tsx` | ✅ (не показывается при `prefers-reduced-motion`) |
| Позначити багато товарів разом не можна | `Products.ts` без `disableBulkEdit`; Payload 3.92 даёт штатное массовое «Редагувати» выбранных строк | ⚠ скорее всего можно через стандартное массовое редактирование списка (в UI не проверял) |
| Видно одразу після збереження | `globalRevalidate(TAG.settings)`; сезон считается на клиенте | ✅ |

---

## Часть 1b — поля админки, которые «включаешь, а ничего не происходит»

Метод: перечислены поля каждой коллекции / глобала / блока (`src/payload/**`, регистрация — `src/payload.config.ts`), по каждому — grep чтений вне `src/payload/`, `src/migrations`, `payload-types.ts`, тестов и `scripts/seed*` (в `src/lib`, `src/app`, `src/components`, `src/integrations`, `src/worker`, `scripts`). Только чтение, ничего не запускалось.

### 1. Мёртвые и частично мёртвые поля

| Коллекция/глобал | Поле (label) | Что обещает админка | Где читается | Вердикт |
|---|---|---|---|---|
| **Banners** (вся коллекция) | text «Текст», link, variant «Вигляд» (dark/light/primary-tint), season «Сезон» (any/halloween/new_year/easter), dateFrom/dateTo «Показувати з/до», dismissible «Можна закрити», published | Полоса-баннер над шапкой, по сезону и датам, с крестиком (докстринг `Banners.ts:7-11`) | Нигде. Нет ни `collection: 'banners'`, ни компонента; только хук ревалидации `payload.config.ts:114`. Сид её не заполняет | **Мёртвая целиком**: 8 полей. Сезонные баннеры не работают |
| Блок `hero` | variant «Варіант» = **A** (default!) | Вариант первого экрана | `HeroBlock.tsx:67` `if (variant !== 'b') return null` | **Частично**: A ничего не рисует. Новый блок «Перший екран» с дефолтом `a` даёт пустое место |
| Блок `hero` | eyebrow «Напис зверху (eyebrow)» | Надпись над заголовком | `HeroBlock` не берёт `eyebrow` из props (`HeroBlock.tsx:58-66`) | **Мёртвое** |
| Блок `categoriesBlock` | variant = **B** «великі фото деталей без фону» | Другая раскладка | `CategoriesBentoBlock.tsx` не читает `variant`, всегда A | **Частично**: B не делает ничего |
| Блок `newArrivals` | pinned «Закріпити вручну» («Решта — автоматично…») | Закрепить товары первыми | `NewArrivalsBlock.tsx:20-24` берёт только heading/limit. Закрепление новинок работает через флаг товара `pinnedNew`, а не через это поле. `pinned` у блоков пикапов/внедорожников работает (`homeVehicleTabs.ts:72`) | **Мёртвое** в этом блоке |
| Блок `partPath` | steps[].image «Фото» | Фото шага | `PartPath.tsx:129-130`: только heading/title/text, сцена нарисована в коде | **Мёртвое** |
| Блок `services` «Послуги» | heading, items[] (title, text, image, link) | Блок услуг | Нет в `REGISTRY` (`BlockRenderer.tsx:43-62`). В проде `BlockPlaceholder` → `null` | **Мёртвый блок**: 5 полей, в выборе блоков есть, на сайте пусто |
| Блок `contactsBlock` «Контакти» | heading, intro, showForm «Показувати форму „Запитати про деталь“» | Блок контактов с переключателем формы | Нет в `REGISTRY`; страница `/contacts` — отдельный роут, блоки не читает | **Мёртвый блок**: 3 поля, вкл. чекбокс |
| Блок `richText` «Текстовий блок» | content | Текст на странице | Рисуется только если это **единственный** блок страницы `[...slug]` (`[...slug]/page.tsx:42`, юридический шаблон). Рядом с другими блоками или на главной — нет в REGISTRY → пусто | **Частично** |
| Settings › Маркетплейси | promRating «Рейтинг на Prom», promReviewsCount «К-сть відгуків на Prom» | Показать рейтинг Prom | Нигде (только сид) | **Мёртвые** |
| Settings › Маркетплейси | marketplaces.avtopro «avto.pro» | Ссылка | Нигде. В комментарии `Footer.tsx:183-184` прямо сказано: «avto.pro … lives in settings only» | **Мёртвое** (осознанно) |
| Settings › Контакти › Соцмережі | socials.viber «Viber» | Ссылка на соцсеть | Нигде. `Footer.tsx:216-217`: «socials.telegram / socials.viber stay in the model but are not shown», Viber берётся из messengers.viber | **Мёртвое** |
| Settings › Соцмережі | socials.instagram, socials.facebook | Иконки соцсетей | Только `sameAs` в JSON-LD (`lib/seo/jsonld.ts:191-192`); видимой иконки нет (футер: Telegram/Viber/TikTok, `Footer.tsx:218-222`) | **Частично**: только для SEO |
| Settings › Контакти | phones[] «Телефони» (массив) | Список телефонов | Везде `phones?.[0]` (`SiteHeader.tsx:20`, `contacts/page.tsx:80`, `[...slug]/page.tsx:54`, `jsonld.ts:187`) | **Частично**: 2-й и следующие номера нигде не видны |
| Settings › Замовлення › delivery | paymentNote «Приймаємо — приписка (умови оплати…)» | Приписка в «Приймаємо» на странице товара | Объявлено в типе `ProductDelivery.tsx:52`, но в разметке не используется (используются только 8 соседних полей, `:120-151`) | **Мёртвое** |
| Settings › Замовлення | keycrmBaseUrl «Адреса вашого KeyCRM (для посилань на замовлення)» | Ссылка из заказа в KeyCRM | Нигде (только докстринг `Orders.ts:10`) | **Мёртвое** |
| Settings › payment.prepayment | enabled «Пропонувати часткову передплату», conditionText | Включить/выключить предоплату | На checkout работает (`checkout/page.tsx:65-69`). Но на странице товара строка «габаритна → передплата N ₴» показывается **независимо** от `enabled`, и сумма подставляется 3000, если пусто (`ProductView.tsx:122-124`; `product/[slugSku]/page.tsx:228` передаёт только `amount`) | **Частично**: на странице товара выключатель не действует. Не уверен, баг это или решение (§5 «лише показується»), надо спросить |
| Settings › Сезон | current = halloween / easter | Праздничный режим | Работает только наклейка на карточках и фото товара с флагом `seasonalDecor` (`SeasonSticker.tsx`). Общий эффект есть только у Нового года (снег, `SeasonProvider.tsx:31`). Сезонных баннеров нет (Banners мёртвая) | **Работает, но узко**: без товаров с «Святкова наклейка» Геловін/Великдень на сайте не видны |
| Products | completeness «Комплектність» | Текст комплектности | Нигде (единственный grep-hit — слово в комментарии `worker/monopay-reconcile.ts:27`) | **Мёртвое** |
| Products | needsTranslation «Потребує перекладу (імпорт)», описание «Ставиться сама, коли з Prom прийшов лише російський текст» | Флаг ставится сам | Никто не пишет и не читает (grep по `src` и `scripts`: только определение) | **Мёртвое**: обещание в описании ложное |
| Products | isOriginal «Оригінал / аналог» | Оригинал или аналог | Только Google-фид (brand/mpn, `lib/feeds/google.ts:44-61`) и импорт. На странице товара, в карточке и quick view не показывается | **Частично** (только фид) |
| Categories | description «Опис» (localized) | Описание категории | Нигде: страница категории и SEO берут seoDescription или шаблон (`seo/templates.ts:254-264`), `CatalogView` его не выводит | **Мёртвое** (не уверен лишь в том, задумывалось ли поле для вывода; чтений нет) |
| PickupPoints | mapCoords.lat/lng «Координати на карті» — «Де поставити позначку пункту на карті» | Метка на карте | Только `geo` в JSON-LD (`jsonld.ts:240-245`). Карта на «Контакти» — iframe из `mapEmbedUrl`, координаты на неё не влияют | **Частично**: подпись обещает метку, работает только SEO |
| PickupPoints | phone «Телефон» | Телефон пункта | Только JSON-LD `telephone` (`jsonld.ts:233`); видимо нигде | **Частично** (только SEO) |
| Feeds | google.newSince | — | В UI поля нет (`FeedsClient.tsx:126`, без `withDate`); `getGoogleFeed` дату не учитывает (`data/feeds.ts:83-89`) | Мёртвая колонка, в админке не видна |
| Feeds | keycrm.key, keycrm.newSince | — | У KeyCRM нет ссылки-фида (`data/feeds.ts:114`), UI их не показывает | Мёртвые колонки, в админке не видны |
| Feeds | keycrm.autoTransfer «Автопередача в KeyCRM», autoTransferChangedAt | — | Отложено осознанно (`Feeds.ts:33-40`), `hidden`, никто не читает | Осознанно мёртвые, скрыты |

### Проверено и работает (из «особого внимания»)
- `showLanguageSwitcher`: шапка, мобильное меню, noindex/hreflang для ru.
- `seasonalDecor`: карточки всех списков (`CARD_SELECT` + `toProductCardData`), страница товара.
- `season.manualOverride`, `dateFrom`, `dateTo`: `lib/season.ts`.
- `featured` (бегущая рамка), `pinnedNew`, `onSale`/`oldPrice`, `showDescription`, `bulkyOverride`, `boughtTogether`, `alternatives`, `searchKeywords` (поиск + Prom-фид).
- `gtmId`, `fop.*`, `notifyEmail`, `minOrder`, `dispatchCutoffHour`, `headerNote`, `channelNotes`, `quickView.services`, `payment.cardOnline`/`cashOnDelivery`/`invoiceValidityHours`, `delivery.*` (кроме paymentNote).
- Глобал Seo: все 18 шаблонов. VacanciesPage: все 9 полей.
- Блоки: `stats.accent`, `hotOffers.openDialog` (вариант `fuel` уходит в лид `sto`, `leads/validate.ts:30`), `benefits.shipDay`/`icon` (все 3 значения), `telegram.icon` (все 3), иконки `hero.tiles` (все 4), `whatElseWeDo`, `videoCheck`, `faq`, `reviewsBlock.limit`, `team`, `ctaText`, `aboutHero`, `pickupsParts`/`suvsParts` (включая `pinned`).
- `models.bodyType`: все 3 значения, включая `passenger` (`CatalogView.tsx:161-163`).

### 2. Служебные поля, на сайте не показываются намеренно (только названия)

- Settings: `monopayWebhookPubKey`, `monopayPubKeyFetchedAt`.
- PricePause: `items`, `foundAt`, `appliedAt`, `appliedCount`.
- Products: `keycrmOfferId`, `keycrmProductId`, `promId`, `oemNormalized`, `crossNormalized`, `previousSkus`, `importBatch`, `importKey`, `needsReview`, `reviewReasons`, `lifecycle`, `firstPublishedAt`, `keycrmIssue`, `keycrmIssueText`, `keycrmIssueAt`, `soldAt` (ставится сам, вне payload не читается), `siteDescriptionPreview`/`publishControls` (UI-поля админки).
- Categories: `specTemplate.*` (key/name/type/unit/required/options/requiredForTypes) — работают в импорте таблицы (`product-import/analyze.ts:121-131`), не на витрине.
- Models: `skuPrefix` (артикулы, renumber). PartTypes: `positionRule`, `aliases` (импорт).
- Donors: `notes`. Reviews: `phone` (вырезается, `data/index.ts:1157`). Users: `name`, `role`.
- Leads (все поля + utm), LeadPhotos, Orders (≈45 полей: sync, monoPay, utm, idempotencyKey, cancel), ImportBatches/ImportRows/ImportPhotos/ImportUploads, KeycrmChecks/KeycrmFileExports/KeycrmTransfers, PricePushes, ShippingCache, TelegramMessages — журналы и очереди воркера и импорта. Их пишет и читает сервер. Отдельно проверен только чекбокс `ImportBatches.newArrivals` — работает (`product-import/create.ts:229`). Остальные поля журналов по одному не грепались.

### 3. Покрытие (сколько полей проверено)

| Коллекция/глобал/блок | Полей | Мёртвых / частичных |
|---|---|---|
| Settings | 49 | 7 мёртвых (promRating, promReviewsCount, avtopro, socials.viber, paymentNote, keycrmBaseUrl; плюс Banners-зависимость сезона) / 4 частичных (instagram/facebook, phones, prepayment.enabled+conditionText на странице товара, сезон halloween/easter) |
| Seo | 18 | 0 |
| VacanciesPage | 9 | 0 |
| PricePause | 4 | служебные |
| Feeds | 8 | 5 скрытых мёртвых колонок |
| Blocks (21 тип) | ≈105 | services (5), contactsBlock (3), hero.eyebrow, newArrivals.pinned, partPath.steps.image — мёртвые; hero.variant=a, categories.variant=b, richText — частичные |
| Products | ≈61 | completeness, needsTranslation — мёртвые; isOriginal — частичное |
| Banners | 8 | 8 (вся коллекция) |
| Brands | 5 | 0 |
| Categories | 14 | description |
| Donors | 6 | 0 (notes служебное) |
| Media | 4 (alt + 3 размера) | 0 |
| Models | 11 | 0 |
| Pages | 6 | 0 |
| PartTypes | 10 | 0 |
| PickupPoints | 11 | 2 частичных (mapCoords, phone) |
| Reviews | 7 | 0 |
| SearchSynonyms | 3 | 0 |
| Vacancies | 10 | 0 |
| Users | 2 | служебные |
| Leads + LeadPhotos | 14 | служебные |
| Orders | ≈45 | служебные (только перечислены, по одному не грепались) |
| Import* / Keycrm* / PricePushes / ShippingCache / TelegramMessages | ≈95 | служебные (только перечислены; по одному не грепались, кроме ImportBatches.newArrivals) |

Неуверенности:
- `prepayment.enabled` на странице товара может быть осознанным решением («сайт лише показує»).
- `categories.description` может быть задумано на будущее.
- Служебные коллекции целиком не проверялись поле за полем на «пишется, но не читается».

---

## Часть 2. ROADMAP целиком — статус, проверка, оценки (аудит перед сдачей, 18.12.2026)

Режим: только чтение docs/ и кода. Источники: `docs/ROADMAP.md`, `docs/DEPLOY.md` §6.3, §15, §17–§22, `docs/stages/KEYCRM_PLAN.md` §6–§7, `docs/DEV_CONTEXT.md` §6/§11, отчёты из `docs/stages/`, `git log`.

### 0. Ключевые факты для всей таблицы

**Что стоит на проде.** ROADMAP «Стан на 17.12»: прод — версия `5beca8a`. 18.12 была ещё одна выкладка: передачу цен из KeyCRM включили на проде (DEPLOY §20.19 «Выполнено 18.12»), и это код 18.12 11:59–12:44. Точный sha прода после 18.12 в документах не записан (последний записанный — `5beca8a`, 17.12); по датам коммитов это не раньше `7668539` — вывод, не факт. **Всё, что закоммичено после него, в документах как выложенное не значится.** Сюда входят Доводка 1 (кэш `/_next/image`, С1б, футер), Доводка 2 (ФОП, ряд категорий, GTM, «Стара ціна» с миграцией), «Адмінка простіше», «Фід Prom: групи», инструкция. Отчёт Доводки 1 прямо пишет: «Кэш картинок на проде не проверялся (нужна выкладка)». `origin/main` = локальный `main` = `bd3b781`, то есть всё запушено, но факта Deploy в Dokploy нет.

**Переменные и флаги на проде** (что известно из документов):

| Переменная / флаг | На проде | Источник |
|---|---|---|
| `SITE_ENV=prelaunch` | задано, индексация закрыта | ROADMAP «Переїзд», DEPLOY §20.4 |
| `KEYCRM_ENABLED=true` + вебхуки | включено, вебхуки перенаправлены на прод | DEPLOY §20.12–20.13 («§20 повністю» по ROADMAP), KEYCRM_PLAN §7 (связка 17.12 на проде) |
| `PRICE_FROM_KEYCRM`, `PROM_PRICE_PUSH`, `PROM_API_TOKEN` | включено 18.12, проба ACT06-0001 прошла | DEPLOY §20.19, §6.3 |
| `TELEGRAM_BOT_TOKEN` / `CHAT_ID` | по плану §20.12/§20.14 включаются на проде «значениями stage». ROADMAP: «§20 повністю», правило менеджерам №6 ссылается на «Telegram-чат замовлень». Прямой записи «telegram:test на проде — Надіслано» нет | косвенно: включено |
| `NOVAPOSHTA_API_KEY` | не нужен: справочник НП работает без ключа (`src/integrations/novaposhta/index.ts:8`, DEPLOY §6.3). Задан ли — не знаю, в документах нет | код |
| `DELIVERY_API_KEY` | код его не читает: API Delivery без ключа (`src/integrations/delivery/index.ts:9`, DEPLOY §6.3) | код |
| `RESEND_API_KEY` / `EMAIL_FROM` | **не знаю: в документах нет.** `notifyEmail` намеренно не задан: письма менеджеру не нужны, уведомления только в Telegram (владелец 16.12) | STAGE_CLIENT_BRIEF_1612_PROMPT п.3 |
| `MONOPAY_TOKEN` | по документам не подключён: «вмикання monoPay — не скоро (власник 10.12)», в политике monoPay «при підключенні» | ROADMAP «Відкладене», DEV_CONTEXT §11 |
| GTM (`settings.gtmId`) | кода на проде, вероятно, ещё нет (см. выше); ID контейнера в документах не назван | STAGE_POLISH_2_REPORT |
| R2-бэкапы | не настроены (после запуска), опора — копии хостинга и ручной дамп | DEPLOY §15 |
| Прокси Cloudflare | выключен (DNS only), `CLIENT_IP_HEADER=x-real-ip` | DEPLOY §20.4, ROADMAP «Після запуску» |

**Договор.** В репо есть только две цитаты:
- «Інтеграція з KeyCRM для передачі замовлень, отримання цін і залишків» (CATALOG_PLAN Р92, STAGE_PRICE_SYNC_1_PROMPT);
- «GA4 і GTM, відстеження» (STAGE_POLISH_2_PROMPT).

Остальной состав договора и §11 CHAT_CONTEXT — вне репо. Где ниже написано «по договору — не знаю», это и имеется в виду.

**Обозначения.**
- **ПРОД✓** — работает, проверено на проде (дальше — где это записано).
- **КОД** — код есть, в живой цепочке не проверено.
- **НЕТ** — не сделано.

### 1. Основная таблица — строки 🟡 / 🔵 / ⬜

| Пункт | Статус | Что не проверено / кто | Оценка CC | Зависит от клиента | Предложение + причина |
|---|---|---|---|---|---|
| 3c Каталог и товар | ПРОД✓ по факту: прод работает с 16.12, 1419 товаров (KEYCRM_PLAN §7), `check:seo` на прод-образе — 1344 стр. (С1). Формальной приёмки нет, статус «на перевірці» с 30.11 | Пункты «Что проверить руками» в отчёте 3c (стр. 76, 513) приёмкой не закрыты — владелец | 0 (закрыть статус) | нет | бажано закрыть в ROADMAP: функциональность в бою, висит только статус |
| Deploy-prep | ПРОД✓: первый деплой 05.12, переезд 16.12 по DEPLOY §20 | На VPS не проверено: юнит `server-setup.sh` (DEPLOY «Что проверено» §3/§5), заливка в R2 (§15), вебхук автодеплоя (не нужен — Deploy вручную) | 0 | R2 — да | можна закрыть; хвосты — в R2 и «Безпека» |
| 4 Поиск | ПРОД✓ по факту (в бою с 16.12). 12 запросов из «Что проверить руками» (STAGE_4_REPORT:152) не отмечены | Ручной прогон 12 запросов на проде — владелец (~15 мин) | 0 | нет | бажано: 15 минут, закрывает этап |
| Імпорт Prom | ПРОД✓: каталог на проде импортирован и связан (1419 карточек; `prom:sync` 17.12 — DEPLOY §20.18) | Очередь «на перевірці» (`needsReview`) не разобрана; отчёт по скрытым — команда `polish1/HIDDEN_PRODUCTS_COMMAND.md`, запуск — владелец | 0 код; ручной разбор — менеджер | да (решения по товарам) | бажано: запустить отчёт по скрытым и отдать клиенту список |
| Фіди | Частично ПРОД✓: файлы каталога и остатков KeyCRM и «Заміна кодів Prom» применены 17.12 (KEYCRM_PLAN §7, FEEDS_MAPPING §1.2). КОД: ссылка Prom YML — проба на 1–2 новых деталях не делалась; Google Merchant — фид в кабинет не подан | Проба Prom — владелец по плану STAGE_PROM_FEED_CHECK_REPORT; Merchant Center — владелец после открытия | 0 до пробы; Д2 ~1–2 ч | да (группы Prom, кабинет) | бажано: проба Prom до сдачи (после сдачи доступа к кабинету может не быть); Merchant — после открытия |
| 5 Кошик, чекаут, НП, Delivery, monoPay, email | Частично: корзина и чекаут с НП/Delivery/самовывозом в бою. «Сайт → KeyCRM → резерв» проверено 08.12 на stage (KEYCRM_PLAN §6). **Живого заказа с сайта на проде в документах нет.** monoPay — КОД (не включён). Email покупателю — Resend на проде: не знаю | Тестовый заказ на проде (Р86 — по решению владельца), включая заказ с Delivery (Доводка 1 п.4) — владелец; monoPay — нужен мерчант клиента | 0 код; заказ ~30 мин владельца | monoPay — да (договор эквайринга) | **до здачі обов'язково** — один сквозной заказ сайт → KeyCRM → вебхук статуса: «передача замовлень» есть в договоре (Р92). monoPay — можна не робити (решение «не скоро»); по договору — не знаю |
| Заявки | КОД/частично: приём и защита проверены на прод-образах (STAGE_LEADS). Письма менеджеру отключены решением 16.12, заявки уходят в Telegram (если он включён — см. §0) | Не проверено: реальная заявка на проде с сообщением в Telegram; лимит частоты по `x-real-ip` за Traefik — владелец | 0 | нет | бажано: одна тестовая заявка на проде и проверка чата (~5 мин) |
| 7 Аналітика | КОД: SQL сверен на локальной базе; вид страницы, вкладки, CSV и доступ менеджера в браузере не смотрели (STAGE_7_ANALYTICS_REPORT:83) | Владелец: открыть `/admin/analytics` на проде под админом и менеджером. Продаж пока ноль, пока заказы не дошли до «Виконано» | 0 | нет | бажано: 10 минут, раздел увидит клиент |
| 8b SEO-разметка | КОД/частично: `check:seo` зелёный на прод-образе (С1, Доводка 2); на боевом домене полный `check:seo --index=closed` по §20.15 в документах не записан как выполненный. Rich Results Test ни разу (план SEO §1) | Rich Results по коду страницы (`.regression/rich/*.html`) — владелец, можно и до открытия | 0 (правки по итогам ~1 ч) | нет | бажано до сдачи: Rich Results по коду — 15 мин владельца |
| 8a SEO-основа | ПРОД✓ частично: robots/noindex prelaunch и редиректы www/http проверены curl'ом в день переезда (§20.8/§20.15, «§20 повністю»). Открытый режим — только на прод-образе | §21 после открытия — владелец | 0 | нет | закрыть статус; открытый режим проверить в день открытия |
| Швидкість А1–А3, А6 | ПРОД✓ по выкладке (задеплоено 07.12, в main). Замеры — на стенде | Lighthouse на сервере не снимали | 0 | нет | можна закрыть |
| Швидкість, партія 20 | КОД на проде (в main до 16.12). Задержка ~1 с — замер на сервере не сделан (`speed20/SERVER_MEASURE.md`), заголовки кэша на проде не смотрели | Владелец на сервере: замер по шагам, `Cache-Control` у фото | 0; по итогам замера — отдельная партия, не знаю | нет | бажано: замер владельцем ~20 мин; без него хвост висит неопределённо |
| Швидкість, партія 21 | КОД на проде (в main с 10.12); отчёта в репо нет («—») | Нечего, кроме визуальной регрессии — владелец | 0 | нет | можна закрыть |
| Вакансії | Вероятно, на проде: клиент проверяет «тексти вакансій» (ROADMAP «Чекаємо»). Факт `seed:vacancies` на stage/prod не записан | Тексты — клиент; форма отклика на проде — владелец | 0 | да (тексты) | бажано: дождаться текстов или снять публикацию (решение 08.12: «снять, пока клиент не подтвердит») |
| Тексти сторінок | ПРОД✓ данные: `seed:legal --write` 16.12. Тексты и реквизиты ФОП проверяет клиент. Правка оферты п.1 и абзац политики про GTM (Доводка 2) на прод не применены — `seed:legal` после деплоя | Клиент — тексты; владелец — `seed:legal` после выкладки Доводки 2 | 0 | да | **до здачі обов'язково**: оферта и политика — публичные юридические тексты; политика сейчас не называет GTM/monoPay/Resend (STAGE_LEGAL_TEXTS сверка) |
| Чекаут, партии 17–22 | КОД на проде (в main с 08–10.12). Живые ответы НП использовались при разработке | Не проверено в браузере на stage/prod: список городов поверх Delivery, почтоматы отдельно, обязательный пункт (отчёты 19/19а) — владелец | 0 | нет | бажано: проходит тот же тестовый заказ (п. 5) |
| KeyCRM, тест 08.12 | Поглощено полной связкой 17.12 на проде (KEYCRM_PLAN §7). Звено «сайт → KeyCRM» проверено 08.12. Ссылки на адрес окружения (FILE_LINKS) работают на проде: файл каталога импортирован в KeyCRM 17.12 | Сквозной заказ сайта на проде — как в п. 5 | 0 | нет | закрыть статус ✅, остаток — в п. 5 |
| Головна: банери по два в ряд | КОД на проде (в main с 09.12); отчёта нет | Визуал 390/768/1280 — владелец | 0 | нет | можна закрыть после взгляда |
| Головна: блок Telegram | КОД на проде. Блок добавляется в админке вручную; добавлен ли на прод — не знаю | Вид 390/1280 и наличие блока на главной — владелец | 0 | нет | бажано: 5 минут |
| Telegram, партія 25 | Вероятно ПРОД✓: §20.12/20.14 входят в «§20 повністю». Прямой записи «Надіслано» нет | Владелец: `docker exec $WK_PROD pnpm telegram:test`, заявка с фото и отзыв — «Надіслано» в журнале | 0 | нет | **до здачі обов'язково** — подтвердить одной командой: это единственный канал уведомлений менеджерам (почту отключили 16.12) |
| Сезон, партія 24а | КОД на проде; отчёт в чате, в репо записей о проверке нет | Владелец: включить «Новий рік» в админке, посмотреть снег и наклейку; выключить | 0 | нет | бажано: сейчас декабрь, клиент увидит первым делом |
| Форми, партія 24б | КОД на проде; отчёт в чате. DEPLOY §18 просит проверить на stage заявку с 1 и 3 фото — факта нет | Владелец: заявка с фото → Telegram-альбом; отзыв → модерация | 0 | нет | бажано: вместе с проверкой Telegram |
| Відповіді клієнта 14.12 | ПРОД✓ данные: `apply:client-1412` применён — STAGE_CLIENT_BRIEF_1612_REPORT шаг 0: «на проде тоже, после 1412» | Нет | 0 | нет | закрыть статус ✅ |
| Доводка 1 | КОД, **на прод не выложено** (по документам): кэш `/_next/image` требует каталог `/data/prod/image-cache` до Deploy (§20.5/§20.20), С1б, футер | Владелец: mkdir/chown → Deploy → §20.20 п.2–4; Rich Results по `home.html` | 0 | нет | **до здачі обов'язково** выложить: без каталога web падает в EACCES на кэше картинок (§20.20 п.1) |
| Доводка 2 (ячейки «Статус», «Промпт», «Звіт» в строке ROADMAP **отсутствуют** — в строке 3 ячейки вместо 5) | КОД: ФОП, ряд категорий, Delivery-тест, GTM (проверен на прод-образе), «Стара ціна» (миграция `20261218_175813_discount_old_price` удаляет `discount_percent`). **На прод не выложено** | Владелец: Deploy (с дампом — есть миграция, §20.17 п.3), `seed:legal --write`, очистить ФОП в админке, вписать GTM ID, Tag Assistant; проверка «Стара ціна» по чек-листу отчёта | 0 | GTM — да (аккаунт Google/GTM-контейнер клиента) | **до здачі обов'язково**: GTM/GA4 — в договоре («GA4 і GTM, відстеження»); без ID контейнера на сайте ничего не грузится. Также поправить строку ROADMAP |
| Адмінка простіше | КОД, на прод не выложено; таблицу подсказок проверяет владелец | Владелец: `admin-simple/hints.md`, вход под менеджером («Донори» скрыты) | 0 | нет | **до здачі обов'язково** выложить: на этот вид админки опирается инструкция для клиента |
| Інструкція для клієнта | Документ готов (`docs/client/guide/`); не перенесён в Google Docs; п.8–10 отчёта уже исправлены (`bd3b781`) | Владелец: тон, состояние прода (цены из KeyCRM вкл., ключ Prom-ссылки), раздел 7 после пробы Prom | 0 | нет | **до здачі обов'язково** — это и есть материал сдачи (по договору — не знаю) |
| Фід Prom: групи (🔵) | КОД: правило групп, файлы «Ідентифікатор_групи», список «без группы». На прод не выложено; проба не делалась | Владелец: импорт групп в Prom → проба 1–2 товаров (план STAGE_PROM_FEED_CHECK_REPORT) | Д2 ~1–2 ч + тесты (по итогам пробы); Д1 ~0,5 ч | да (кабинет Prom, группы 4 моделей) | бажано до сдачи: проба требует кабинета Prom, после сдачи доступ могут забрать |
| 8 SEO: решта (⬜) | НЕТ: Rich Results по живому URL, кабинеты Google/Bing; SEO-тексты. Страницы «тип+модель» (8c) уже есть: 90 страниц ≥3 товаров, 307 на пустые (SEO-план §8) | Владелец после открытия (С5) | С5 правки по диагностике ~0,5–1 сессия; SEO-тексты — не знаю (по данным Search Console) | да (доступы Google, тексты) | можна не робити до сдачи: план SEO привязывает к неделе после открытия; Rich Results по коду — см. 8b |
| SEO і ШІ — С1 | ПРОД✓ данные: `apply:seo-c1` применён на проде (Доводка 1: «описания по шаблонам С1 применены на проде»). Rich Results Test не делался | Владелец: Rich Results по `.regression/rich/` | 0 | нет | закрыть после Rich Results |
| 9 Кеш/Cache Components (⬜) | НЕТ | — | 3–5 сессий (оценка: переход на Cache Components + снятие `force-dynamic`, ADR 0009; Lighthouse на сервере) | нет | можна не робити до сдачи: архитектурная работа, сайт работает на `force-dynamic` + `unstable_cache` |
| 10 Безпека (⬜) | НЕТ. CSP в Report-Only, `'unsafe-eval'` не снят (`next.config.ts:9`); `middleware` → `proxy` не сделано | — | аудит ~1 сессия + правки ~1 сессия | ключи Prom/KeyCRM перевыпускает владелец; ключ Prom API был на скриншоте 11.12 | **до здачі обов'язково** по решению владельца («Сесія 3: аудит → правки → відкриття»); по договору — не знаю |
| 11 QA, запуск, мониторинг (🟡) | Частично: сезоны сделаны (24а), запуск на домене — да (индексация закрыта). НЕТ: мониторинг (код не читает `SENTRY_DSN`, DEPLOY §6.3), полный визуальный QA против канваса не оформлен | — | мониторинг ~0,5–1 сессия (зависимость — согласование); QA — не знаю (зависит от охвата) | нет | бажано: хотя бы алерт «сайт не отвечает» — по договору не знаю |

### 2. «До відкриття для пошуку»

| Пункт | Статус | Что не проверено / кто | Оценка CC | Зависит от клиента | Предложение + причина |
|---|---|---|---|---|---|
| Сесія 3 — етап 10 «Безпека» | НЕТ | — | ~2 сессии (аудит + правки) | частично (перевыпуск ключей Prom/KeyCRM — владелец) | **до здачі обов'язково** (решение владельца 18.12; ключ Prom засвечен 11.12) |
| Импорт по ссылке на фид в кабинете Prom | Решение открыто; механизм в кабинете есть | Владелец решает после пробы фида | 0 | да | бажано решить до сдачи вместе с пробой |
| Два объявления Prom вне связки (3038399837, 3228188941) | НЕТ (ручная работа) | Завести вручную в админке / путём Б | 0 (руками ~15 мин) | нет | бажано: иначе их остаток и цену не ведёт KeyCRM |
| 74 объявления «Ціна від» | Клиент правит на Prom; **команды снятия причины `price_from` нет** | — | ~1 ч + тест (команда план/`--write`) | да (сначала клиент) | бажано: без команды 74 карточки остаются скрытыми |
| 5 скрытых карточек из `prom:sync` 17.12 | НЕТ (ручная проверка модели и открытие) | Владелец/менеджер в админке | 0 | частично | бажано |
| Розмітка повернення (С1б) | Сделано 18.12, **не выложено** (Доводка 1); Rich Results — после открытия | Владелец | 0 | нет | закрыто кодом; выложить вместе с Доводкой 1 |
| Проба фида Prom на 1–2 новых деталях | НЕТ (план есть) | Владелец в кабинете Prom | 0 | да (кабинет) | бажано до сдачи (доступ к кабинету) |
| Д2: сайт сам находит `promId` нового объявления | НЕТ | по итогам пробы | ~1–2 ч + тесты | нет | бажано, если проба покажет, что `prom:sync` не связывает |
| Само открытие (§21) | НЕТ | Владелец по команде | 0 (Deploy + проверки ~30 мин) | нет | по решению владельца: после «Безпеки» |
| Показать оферту, возврат и политику юристу | Решение владельца открыто | — | 0 | да | бажано; по договору — не знаю |
| Чекаємо: насос 16700EB30B (`GC99-0084`) | Ждём ответа клиента | Клиент | 0 | да | бажано получить до сдачи (объявление Prom вне связки) |
| Чекаємо: фото `HLX05-0044`, `TRG02-0030` | Опубликованы с заглушкой | Клиент | 0 | да | можна после: товар продаётся и с заглушкой |
| Чекаємо: 4 черновика (`B2500-0004`, `FR98-0115/0116`, `L296-0060`) | Ждём ответа (дубль или новое) | Клиент | 0 | да | бажано |
| Чекаємо: тексты 4 страниц, вакансий, реквизиты ФОП | Ждём; ФОП в сиде пустой, на сайте пустые строки скрываются (Доводка 2 — не выложено) | Клиент; владелец — очистить заглушки ФОП в админке прода, если они там есть (не знаю) | 0 | да | **до здачі обов'язково** хотя бы убрать заглушки `[…]` с оферты |

### 3. «Після запуску»

| Пункт | Статус | Что не проверено / кто | Оценка CC | Зависит от клиента | Предложение + причина |
|---|---|---|---|---|---|
| Сесія 2: GTM, «Стара ціна» | КОД (см. Доводка 2), не выложено | Владелец: Deploy, ID контейнера, Tag Assistant, GA4 Realtime, Meta Test Events | 0 | да (GTM/GA4 аккаунт) | GTM — **до здачі обов'язково** (договор); скидка — бажано (акционных товаров сейчас нет) |
| Сесія «Адмінка»: WhatsApp, фильтр деталей без фото | НЕТ. Иконка `WhatsAppIcon` уже есть (`src/components/ui/icons.tsx:195`); поля и фильтра нет | — | WhatsApp ~1–2 ч (поле settings + миграция + §4 + вывод); фильтр ~1 ч | WhatsApp — да (номер) | можна после запуска (решение владельца 17.12) |
| Rich Results по живому URL, Search Console, Merchant Center, Bing | НЕТ (после открытия, С5) | Владелец | правки по диагностике ~0,5–1 сессия | да (Google-аккаунты клиента) | бажано завести кабинеты на аккаунт клиента до сдачи доступов (по SEO-плану кабинеты можно создать заранее) |
| Прокси Cloudflare | НЕТ; репетиция С3 не проводилась | — | ~1 сессия (С3) + владелец в Cloudflare/Dokploy | да (аккаунт Cloudflare) | можна после |
| Полная русская версия | НЕТ | — | не знаю: интерфейс, справочники и тексты — от 2–3 сессий + перевод контента | да (тексты) | можна не робити до сдачи (решение владельца 10.12 — отдельный этап); по договору — не знаю |
| Автобэкапы в R2 (§15) | КОД есть (`deploy/backup.sh`), не настроено | — | ~0,5 сессии вместе с владельцем | **да**: клиент подключает R2 и выдаёт роли | бажано до сдачи: сейчас бэкап — копии хостинга и ручной дамп на Mac владельца; после сдачи дамп у владельца не будет |
| Видео-инструкция по админке | НЕТ | Владелец | 0 (CC не участвует) | нет | по решению владельца |
| Одна ветка вместо двух | ✅ закрыто 18.12 | — | — | — | — |
| Удаление stage (§22) | НЕТ (stage остановлен, не удалён) | Владелец, ~15 мин | 0 | нет | бажано до сдачи: на сервере клиента не должно оставаться чужого |

### 4. «Відкладене (хвости)»

| Пункт | Статус | Что не проверено / кто | Оценка CC | Зависит от клиента | Предложение + причина |
|---|---|---|---|---|---|
| Мягкий сброс кэша списков | НЕТ, решения нет | — | дослід ~0,5 сессии | нет | можна не робити |
| Пункты приёма-выдачи НП в «на відділення» | ✅ закрыто 10.12 | — | — | — | — |
| Ссылка футера «Оплата і доставка» | ✅ закрыто 10.12 | — | — | — | — |
| Оплата сервера Hostpro до 11.12 | Не знаю: факт оплаты в документах не записан. Сервер работает 18.12 (§20.19) | Владелец/клиент | 0 | да | бажано отметить в ROADMAP |
| Удалить тестовые заказы со stage до запуска | Выполнено в рамках §20.1 (ROADMAP: «§20 повністю»); строка в ROADMAP не закрыта | — | 0 | нет | закрыть строку |
| Убрать заглушки ФОП; оферта юристу; политика по сверке | Код: пустое не показывается, сид пустой (Доводка 2, не выложено). Абзац политики про GTM — в сиде; monoPay/Resend не названы; юрист — решение открыто | Владелец: выложить, `seed:legal --write`, очистить ФОП в админке | 0 | да | **до здачі обов'язково** (юридические тексты, GTM в политике — требование GTM/GA4) |
| Политика: дописать monoPay и Resend | НЕТ; условие — «при подключении» | — | ~15 мин + `seed:legal` | нет | если Resend на проде задан (не знаю) — дописать до сдачи; иначе можна после |
| Импорт таблицы клиента v4 | ✅ закрыто 14.12 | — | — | — | — |
| Валидатор данных + форма в админке | ✅ закрыто 14.12 | — | — | — | — |
| Автопередача новых товаров в KeyCRM через API (26.5) | НЕТ (после запуска, решение 14.12); сейчас — путь Б файлом | — | ~1–2 сессии (ARCH §11.3) | нет | можна после: путь Б работает и описан клиенту |
| Страницы футера без содержания | Заглушки убраны из футера 18.12 (не выложено); вернуть со страницами, когда будет контент | — | по странице ~0,5–1 сессии | да (контент) | можна после |
| Приём отзывов с модерацией | ✅ сделано 10.12 (24б); на проде не проверено — см. «Форми» | Владелец | 0 | нет | — |
| monoPay | Код готов; живой мерчант не подключён, «не скоро» | Клиент — договор эквайринга; владелец — сквозной прогон | ~0,5 сессии на включение и прогон | **да** | можна не робити (решение владельца); по договору — не знаю |
| Живые ключи НП, Delivery, почта | НП и Delivery ключи не нужны (код без ключей). Почта Resend — не знаю, задана ли на проде | Владелец: проверить `RESEND_API_KEY` в Environment прода | 0 | да (домен для отправителя) | бажано: без Resend покупатель не получает подтверждение заказа (письмо уходит в лог) |
| Окончательные артикулы | ✅ 02.12 | — | — | — | — |
| Замена кодов на Prom | ✅ 17.12 | — | — | — | — |
| Год поколения Isuzu D-Max (`DMX02`) | НЕТ: год не задан (SKU_PREFIXES.md:93) | — | 0 (поле в админке) | да (подтвердить) | бажано: одна строка в справочнике |
| Разбор очереди «на перевірці» | НЕТ (ручная работа) | Менеджер в админке; отчёт по скрытым — владелец | 0 | да | бажано передать клиенту списком |
| Снег и сезонные наклейки | ✅ 10.12; массовой пометки и фильтра нет — по решению | — | — | — | — |
| `middleware` → `proxy` | НЕТ (`src/middleware.ts`) | — | ~1 ч + прогон | нет | бажано в рамках «Безпеки» (этап 9/10) |
| Задержка ~1 с после простоя | НЕТ: замер на сервере не делали | Владелец по `speed20/SERVER_MEASURE.md` | по итогам — не знаю | нет | бажано: замер 20 мин |
| Логотипы марок без `?v`, подсказки с оригиналом фото, быстрый просмотр 800 | НЕТ | — | ~0,5–1 сессия | нет | можна не робити |
| Lighthouse mobile ≥ 90 на сервере | НЕТ (этап 9) | — | в составе этапа 9 | нет | можна не робити до сдачи |
| Перенос характеристик в `specValues` (импорт Prom + разовый прогон) | НЕТ (скрипта нет) | — | ~1 сессия | нет | бажано: без него у 39 дисков и шин пустой блок «Альтернативи», у двигателей нет кода |
| Ручное заполнение (13 дисков без PCD, 5 двигателей) | НЕТ | Менеджер после переноса | 0 | да | после |
| Описания Prom в данных карточки | ✅ 03.12 | — | — | — | — |
| Том фото в devcontainer с владельцем root | Похоже, сделано в коде: `postCreateCommand … chown node:node /home/node/dls-media` (коммит `b0361f4`, 03.12); строка ROADMAP не закрыта | — | 0 | нет | закрыть строку (сверить) |
| devcontainer: медиа вне дерева (`MEDIA_DIR`) | Частично: том в `devcontainer.json` есть; `MEDIA_DIR` задаётся в локальном `.env` (комментарий `.env.example:88`), не в `.devcontainer` | — | ~15 мин (`containerEnv`) | нет | можна не робити: касается только разработки |
| DEPLOY.md: объём фото | ✅ 03.12 | — | — | — | — |
| Telegram менеджеру: заказ не передан в KeyCRM, расхождения сверки, просроченный счёт monoPay | НЕТ. В Telegram сейчас только цены (`src/worker/keycrm-prices.ts`); остальное — лог и админка. Письмо менеджеру отключено (`notifyEmail` не задан) | — | ~2–3 ч + тесты | нет | **бажано до сдачи**: KeyCRM включён, а сбой передачи заказа сейчас никто не увидит, кроме того, кто откроет админку |
| Отметка оплаты monoPay в KeyCRM | НЕТ | — | ~2 ч | да (monoPay) | можна не робити, пока monoPay выключен |
| `unstable_cache` > 2 МБ | ✅ 07.12 | — | — | — | — |
| «Популярне» (меню, сортировка, бейдж) | НЕТ; нужны данные о продажах | — | ~0,5–1 сессия | нет (нужны продажи) | можна после |
| Заявки в Telegram | ✅ 10.12 (вкл. на проде — см. «Telegram») | — | — | — | — |
| Фото в заявке «Запитати про деталь» | ✅ 10.12 | — | — | — | — |
| «Не знайшли своє авто / деталь? Запитати менеджера» | НЕТ | — | ~1–2 ч | нет | можна не робити (в каталоге ссылка на «Контакти» работает) |
| Форма СТО | ✅ 07.12 | — | — | — | — |

### 5. Сводка

### Не сделано (с оценкой CC)
1. **Этап 10 «Безпека»** (CSP Report-Only → боевой, `'unsafe-eval'`, заголовки, лимиты, загрузки; `middleware` → `proxy`): ~2 сессии; ключи Prom/KeyCRM перевыпускает владелец. До сдачи — обязательно (решение владельца 18.12).
2. **Telegram менеджерам о сбоях KeyCRM** (заказ не передан, расхождения сверки): ~2–3 ч. Бажано до сдачи: почта менеджеру отключена, сбой сейчас не виден.
3. **Команда снятия `price_from` с 74 скрытых карточек**: ~1 ч; сначала клиент правит Prom.
4. **Перенос характеристик в `specValues`** (диски, шины, двигатели): ~1 сессия. Бажано.
5. **Д2 — `promId` нового объявления**: ~1–2 ч, по итогам пробы фида; Д1 ~0,5 ч (группы 4 моделей, зависит от клиента).
6. **R2-бэкапы**: ~0,5 сессии вместе с владельцем; зависит от клиента (R2 и роли). Бажано до сдачи.
7. **Мониторинг** (этап 11; Sentry/алерт доступности): ~0,5–1 сессия, нужна согласованная зависимость.
8. **WhatsApp** ~1–2 ч (нужен номер клиента); **фильтр «без фото»** ~1 ч — после запуска.
9. **Этап 9** (Cache Components, Lighthouse ≥ 90): 3–5 сессий — можно не делать до сдачи.
10. **Полная ru-версия**: не знаю, от 2–3 сессий плюс перевод клиента — после запуска.
11. Мелкое, можно не делать: логотипы и миниатюры (~0,5–1 сессия), «Популярне» (~0,5–1 сессия, нужны продажи), «Запитати менеджера» (~1–2 ч), отметка оплаты monoPay (~2 ч), Cloudflare С3 (~1 сессия), автопередача 26.5 (~1–2 сессии).
12. Руками, без CC: два объявления Prom вне связки, 5 скрытых из `prom:sync`, год D-Max, очередь «на перевірці», удаление stage (§22), замер задержки на сервере, открытие (§21), Rich Results и кабинеты Google/Bing.

### Код есть, в живой цепочке не проверено
1. **Не выложено на прод** (по датам: не раньше `7668539`; факт выкладки не записан): Доводка 1, Доводка 2 (миграция «Стара ціна» — нужен дамп перед Deploy), «Адмінка простіше», «Фід Prom: групи». Перед Deploy — `mkdir/chown /data/prod/image-cache`. Делает владелец.
2. **GTM/GA4 — по договору**: код проверен на прод-образе; нужен ID контейнера (аккаунт клиента), Tag Assistant, GA4 Realtime. Делают владелец и клиент.
3. **Заказ с сайта на проде → KeyCRM → вебхук статуса**: на stage проверено 08.12, на проде записи нет. Плюс заказ с Delivery (как KeyCRM показывает отделение). Делает владелец (Р86).
4. **Telegram на проде**: прямой записи `telegram:test` → «Надіслано» нет; заявка с фото и отзыв не прогонялись. Делает владелец.
5. **Почта покупателю (Resend)**: задан ли ключ на проде — не знаю. Делает владелец.
6. **monoPay**: модуль готов, мерчанта нет. Делают клиент и владелец; решение — «не скоро».
7. **Фиды**: проба Prom YML на 1–2 новых и импорт групп в кабинет Prom — владелец; Google Merchant — после открытия.
8. **Rich Results Test** (товар, проданный, главная, «Контакти», «Стара ціна» и политика возврата) — ни разу. Делает владелец, можно по коду страницы уже сейчас.
9. **Визуально на проде не смотрели**: аналитика (`/admin/analytics`, роль менеджера), сезон «Новий рік», блок Telegram на главной, банеры, чекаут 17–22, 12 поисковых запросов, `seed:legal` после Доводки 2, очистка ФОП, вакансии (тексты — клиент). Делает владелец.
10. **Не проверено на сервере**: кэш `/_next/image` (§20.20), заголовки кэша фото, лимит частоты по `x-real-ip`, юнит `server-setup.sh`.
11. **Строки ROADMAP, где статус отстал от факта**: 3c, 4, Імпорт, 8a, KeyCRM-тест 08.12, «Відповіді 14.12», тестовые заказы (§20.1), том devcontainer. У строки «Доводка 2» нет ячеек статуса, промпта и отчёта.

---

## Часть 3. Сезонные режимы: экспорт `docs/design-export/` против кода

Метод: регистронезависимый поиск (uk/ru/en: halloween, геловін, хелловін, хэллоуин, pumpkin, гарбуз, тыкв, кажан, летюч/летуч, bat(s), easter, великд, паск/пасх, new year, christmas, xmas, новий рік, новый год, snow, сніг/снег, ялинк/ёлк, гірлянд/гирлянд, season, holiday, свят, наклейк, sticker) по всем текстовым файлам экспорта, включая распакованный бандл `DLSAuto-Головна-B.html` (manifest base64+gzip, 25 ресурсов). Совпадения есть только в 4 исходниках: `DLSAuto-Головна.dc.html` (= `index.html`, файлы идентичны), `DLSNewArrivals.dc.html`, `DLSProduct.dc.html`, `DLSProductCard.dc.html` (сдвиг бейджа), плюс копия `DLSNewArrivals` внутри бандла `DLSAuto-Головна-B.html`. В `assets/` и `uploads/` сезонных картинок нет — все рисунки инлайн-SVG. В README экспорта (`DLSAuto-Telegram.README.md`, `DLSAuto-Вакансії.README.md`) про сезоны ничего нет.

**В экспорте нет вообще:** снега (ни canvas, ни частиц, ни `snow`/`сніг`), гирлянд, ёлок, баннера над шапкой, какого-либо переключателя «сезона» (одного выбора сезона), дат. `@keyframes` с сезонным смыслом — только `dlsFlap` (мыши). `requestAnimationFrame`/`canvas` в сезонном коде экспорта не используются (мыши — Web Animations API `el.animate`).

---

### Геловін

| Элемент | Где в экспорте | Поведение/анимация | Файлы/ассеты | В коде |
|---|---|---|---|---|
| Наклейка «тыква» на карточке товара | `DLSNewArrivals.dc.html` стр. 47–64, `<sc-if value="{{ c.pumpkin }}">`, SVG `viewBox 0 0 72 64`, 66×59, `position:absolute; top:-16px; left:-18px; z-index:4; rotate(-10deg)`, двойной drop-shadow; градиенты `pkL/pkM/pkG/pkS` | Статична, без анимации. Показ: `pk = props.halloween ?? true`; тыква — на карточке **с индексом 0** в текущем (отфильтрованном вкладкой) ряду. Привязки к товару/флагу нет — только позиция | инлайн-SVG | **Есть**: `public/images/season/pumpkin.svg` (пути и цвета стопов совпадают с экспортом, 30 тегов = 30), `src/components/season/SeasonSticker.tsx`, CSS `.dls-sticker--card.dls-sticker--halloween` (`src/app/globals.css` ~5585: 4.125rem = 66px, top −1rem, left −1.125rem, rotate −10°). **Частично по поведению**: в коде — по флагу товара `seasonalDecor` при активном сезоне `halloween`, а не «первая карточка ряда»; на любом `ProductCard`, не только в «Нові надходження» |
| Сдвиг бейджа на карточке с наклейкой | `DLSProductCard.dc.html` стр. 163: `badgeLeft: this.props.decor ? '48px' : '8px'`; `decor` ставит `DLSNewArrivals` стр. 296 (`c.decor = pk && i < 6`) | Бейдж уходит вправо на 48px у первых 6 карточек | — | **Есть**: `.dls-pc[data-decor] .dls-pc__badge { left: var(--space-48) }` (`globals.css` ~5261), `data-decor` в `src/components/ProductCard.tsx:177` |
| Тыква над главным фото на странице товара | `DLSProduct.dc.html` стр. 36, `<sc-if value="{{ holiday }}">` → ячейка грида нулевой высоты (`grid-column:{{ photoCol }}; grid-row:1; height:0; z-index:6`) → SVG `72×64` в размере 112×100, `top:-40px; left:-28px; rotate(-12deg)`; градиенты `ppkL/ppkM/...` | Статична. `holiday: this.props.holiday ?? true` (стр. 407) — в редакторе как prop не объявлен, по умолчанию включено. На странице товара нарисована **только тыква** (других сезонных рисунков в `DLSProduct` нет) | инлайн-SVG (тот же рисунок, пути совпадают с карточной тыквой) | **Есть**: `src/components/product/ProductGallery.tsx:98–104` (ячейка `.dls-pd-gallery__decor`, `globals.css` ~1678 — тот же приём нулевой высоты), `.dls-sticker--page` (7rem = 112px, top −2.5rem, left −1.75rem, rotate −12°). Показ — по `seasonalDecor` товара + активный сезон |
| Летучие мыши (вылет из центра экрана) | `DLSAuto-Головна.dc.html` (= `index.html`) стр. 14 (`@keyframes dlsFlap`), 31 (`{{ bats }}`), 33–79 (скрипт) | 18 мышей (`BAT_N = 18`), SVG `0 0 100 40`, ширина 110–198px (`110 + ((i*37)%5)*22`), чёрная заливка `#050608` + оранжевое свечение (2 drop-shadow). Крылья: `dlsFlap 0.32s ease-in-out infinite` (scaleY 1→0.35→1). Полёт: `el.animate` (WAAPI), старт из точки `left:50%; top:42%`, разлёт по кругу (угол i/18·2π ± шум, дистанция 0.8–1.2 × 0.75·диагональ), 3 ключевых кадра (scale 0.5→1.1→1.8, opacity 0→1→1, поворот ±8°/∓6°), длительность 3.8–5.4 с, задержка 0–0.9 с, `cubic-bezier(0.4,0,0.6,1)`; случайность в угле/дистанции/задержке/длительности. **Один раз при монтировании страницы**, затем слой удаляется (`setTimeout(max+100)` → `done`). Слой `position:fixed; inset:0; z-index:9999; pointer-events:none; aria-hidden`. `prefers-reduced-motion: reduce` → мышей нет. Тумблер: prop `bats` (editor boolean, default true) | инлайн-SVG через `React.createElement` | **Нет** — сознательно: DEV_CONTEXT §5 «Эффекты других сезонов (летучие мыши и т. п.) не делаются», PROJECT_CONTEXT §7 «летучие мыши… — не делаются». В `src/` нет `bat`/`dlsFlap` |

Примечание: мыши есть только на основной главной (`DLSAuto-Головна.dc.html`/`index.html`); в варианте B (`DLSAuto-Головна-B.dc.html` и бандл) их нет.

### Новий рік

| Элемент | Где в экспорте | Поведение/анимация | Файлы/ассеты | В коде |
|---|---|---|---|---|
| Наклейка «шапка» (красный колпак с меховой опушкой и помпоном — по рисунку новогодняя/«Санта»; в PROJECT_CONTEXT названа «шапка эльфа») на карточке | `DLSNewArrivals.dc.html` стр. 65–80, `<sc-if value="{{ c.hat }}">`, SVG `0 0 80 64`, 76×61, `top:-18px; left:-20px; rotate(-12deg)`, тень `drop-shadow(0 5px 6px rgba(0,0,0,.28))`; градиенты `dlsHatRed/dlsHatFold/dlsHatFur/dlsHatPom` | Статична. Показ: тот же флаг `halloween ?? true`, карточка **индекс 1** | инлайн-SVG | **Есть**: `public/images/season/hat.svg` (пути/стопы совпадают, 46 = 46 тегов), `.dls-sticker--card.dls-sticker--new_year` (4.75rem = 76px, top −1.125rem, left −1.25rem, rotate −12°, своя тень как в экспорте). Показ — по `seasonalDecor` + сезон `new_year` |
| Шапка на странице товара | — в экспорте **не нарисована** (`DLSProduct` — только тыква) | — | — | **Частично/сверх экспорта**: `.dls-sticker--page` применяется ко всем трём сезонам с размером и местом тыквы (комментарий в `globals.css` ~5570: «the other drawings take the same width and place») — экстраполяция, в экспорте этого состояния нет |
| Снег | **В экспорте нет** | — | — | **Есть (решение владельца, не из экспорта)**: `src/components/season/snow.ts` — один `<canvas class="dls-snow">`, 64 частицы (32 при ≤767px), кружки r 0.6–2.3, цвет `--color-neutral-400`, падение с покачиванием, rAF, пауза при скрытой вкладке; грузится динамически только в сезоне `new_year` после `load`, не при `prefers-reduced-motion` (`SeasonProvider.tsx`); CSS `.dls-snow` (`globals.css` ~5548: fixed, z 850, fade-in opacity) |
| Гирлянды, ёлки, снежинки-иконки | **В экспорте нет** | — | — | Нет (и не требуется) |

### Великдень

| Элемент | Где в экспорте | Поведение/анимация | Файлы/ассеты | В коде |
|---|---|---|---|---|
| Наклейка «паска с писанками» на карточке | `DLSNewArrivals.dc.html` стр. 143–160, `<sc-if value="{{ c.easter }}">`, SVG `0 0 84 66`, 80×63, `top:-20px; left:-18px; rotate(-6deg)`; градиенты `psSide/psIce` (кулич с глазурью и посыпкой), `egR/egY/egB` (красное/жёлтое/синее яйца) | Статична. Показ: флаг `halloween ?? true`, карточка **индекс 2** | инлайн-SVG | **Есть**: `public/images/season/easter.svg` (пути/стопы совпадают, 60 = 60 тегов), `.dls-sticker--card.dls-sticker--easter` (5rem = 80px, top −1.25rem, left −1.125rem, rotate −6°). Показ — по `seasonalDecor` + сезон `easter` |
| Паска на странице товара | — в экспорте **не нарисована** | — | — | **Частично/сверх экспорта**: как у шапки — размер/место тыквы с `.dls-sticker--page` |
| Отдельные «яйца»/анимации | Нет (яйца — часть рисунка паски) | — | — | — |

### Прочие наклейки в том же наборе экспорта (не входят в три сезона задачи)

| Элемент | Где в экспорте | Поведение | В коде |
|---|---|---|---|
| Подсолнух | `DLSNewArrivals.dc.html` стр. 81–97, `c.sunflower`, 64×66, top −22, left −20, rotate −10° | Индекс 3, тот же флаг `halloween` | **Нет** (в коде сезонов только `halloween` / `new_year` / `easter`; к какому празднику подсолнух — в экспорте не подписано, неоднозначно) |
| Колесо (красно-чёрный диск) | стр. 98–121, `c.wheel`, 60×60, top −20, left −20, rotate −14° | Индекс 4 | **Нет** (смысл/повод не подписан) |
| Ярлык «BLACK FRIDAY SALE» | стр. 122–142, `c.bf`, 80×56, top −18, left −20, rotate −12° | Индекс 5 | **Нет** |

---

### Механизм переключения сезона: экспорт vs код

**Экспорт** — сезона как понятия нет, только демо-тумблеры компонентов:
- `DLSNewArrivals`: `this.props.halloween ?? true` (стр. 295–296). Несмотря на имя, один флаг включает **все шесть** наклеек сразу (тыква, шапка, паска, подсолнух, колесо, BF) на карточках с индексами 0–5 текущей вкладки + `decor` (сдвиг бейджа) у них же — то есть это витрина всех вариантов одновременно, а не выбор одного сезона. В `data-props` компонента `halloween` не объявлен (не тумблер редактора); default `true` ⇒ наклейки рисуются и там, где prop не передан: `DLSAuto-404`, `DLSFavorites`, `DLSSearch`, `DLSAuto-Головна-B` (бандл содержит ту же копию `DLSNewArrivals`). Явно `halloween="{{ true }}"` передаёт только главная (`DLSAuto-Головна.dc.html:20`). Задумано ли показывать их на 404/Обраному/Пошуку — неоднозначно.
- `DLSProduct`: `this.props.holiday ?? true` (стр. 407), в `data-props` не объявлен; только тыква.
- `DLSAuto-Головна`: prop `bats` (editor boolean, default true) — единственный настоящий тумблер редактора.
- Никаких дат, автопереключения, выбора сезона, привязки к товару нет. `prefers-reduced-motion` учитывают только мыши; наклейки статичны.

**Код**:
- Глобал `settings.season` (`src/payload/globals/Settings.ts:352–382`, группа «Святковий режим»): `current` (`none` | `halloween` | `new_year` | `easter`), `manualOverride` («Перемкнути вручну (ігнорувати дати)»), `dateFrom`/`dateTo`.
- Активный сезон считается на клиенте: `activeSeason()` (`src/lib/season.ts`, по календарному дню Europe/Kyiv; пустая граница открыта), тесты `src/lib/season.test.ts`; контекст `SeasonProvider` (`src/components/season/SeasonProvider.tsx`) оборачивает страницы в `src/app/(frontend)/[locale]/layout.tsx:104–106`.
- Наклейка на товаре — флаг `products.seasonalDecor` («Святкова наклейка», сайдбар, `src/payload/collections/Products.ts:629`), передаётся в карточку (`src/lib/productCard.ts:161`, выборка `src/lib/data/index.ts:405`). Рисунок выбирается по активному сезону (одна наклейка на всё сайт, а не шесть разных по позициям).
- Снег — только `new_year`, `prefers-reduced-motion` учтён.
- Коллекция `banners` (`src/payload/collections/Banners.ts`) имеет поле `season` (`any`/три сезона) и даты, но во фронтенде вывод баннера не найден (grep по `src/` — только конфиг, `payload.config.ts`, `revalidate.ts`, тест групп); в экспорте баннер тоже не нарисован (PROJECT_CONTEXT §7 — дизайн-бэклог).
- В быстром просмотре наклейки нет ни в экспорте (`DLSQuickView` совпадений не дал), ни в коде.
- Мелочь: комментарий `src/components/blocks/NewArrivals.tsx:22` «Deferred: the seasonal decals (season = none)» выглядит устаревшим — наклейки в блоке рисует общий `ProductCard` по `seasonalDecor`. Это вывод по коду, не проверено в браузере.

---

