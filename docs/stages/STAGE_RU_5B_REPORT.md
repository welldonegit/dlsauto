# STAGE_RU_5B — русские слова в коде, ссылки /ru, alt, check:ru: отчёт

Промпт — `docs/stages/STAGE_RU_5B_PROMPT.md`. Модель данных и зависимости не менялись, миграций нет.
Украинская витрина не изменилась (скриншоты ниже).

## Коммиты

| Шаг | Коммит | Что |
|---|---|---|
| 1 | `4cefb01` | слова по языку страницы: «деталі», «днів», позиция, «Б/в»/«Новий», «та інші» |
| 2 | `39d4c29` | `localizeHref` — внутренние ссылки из Payload на /ru с `/ru` |
| 3 | `1bc3bd6` | ru для трёх `media.alt` в файлах `apply:ru-content` (данные пишет владелец) |
| 4 | `3f6d567` | `check:ru` ищет и слова без і/ї/є/ґ, allow-лист с причиной |
| 6 | `c2bf50f` | visibility-guard: таймаут 15 с |
| 5 | (этот) | отчёт, ROADMAP, DEV_CONTEXT v1.49 |

## Шаг 1. Слова по языку страницы

`locale` стал **обязательным** аргументом — без него не собирается, TypeScript нашёл все вызовы.

- `partsLabel`/`partsWord` (`src/lib/rules/plural.ts`) — 11 вызовов: CategoriesBento 3, ModelsPicker 3,
  CatalogView 1, description категории / марки / модели / «тип + модель» 4.
- `positionLabel` (`src/lib/rules/position.ts`) — словарь `position` (новый раздел uk/ru); зовут
  авто-описание и SEO-шаблон товара. `POSITIONS`/`POSITION_OPTIONS` (админка, разбор Prom) — без изменений.
- `conditionLabel` (`src/lib/seo/templates.ts`) — раздел словаря `condition` (был); авто-описание, SEO, описание Prom.
- Гарантия в авто-описании — `pluralWord(locale, n, plural.days)`; «та інші» — `autoDesc.andOthers`.
- `productMeta`, `productAutoDescription`, `buildProductAutoDescVars` — опция `locale`.
- Фиды: KeyCRM и Google — `'uk'`; Prom — `description` (ru) по ru, `description_ua` по uk; параметр
  «Стан» в YML — uk (у параметров ru-варианта нет).
- Тесты: `src/lib/seo/locale-words.test.ts` — 51 uk-значение (title, description, авто-описание,
  счётчики) сверяется посимвольно с фикстурой `uk-golden-5b.fixture.json`, снятой **старым** кодом;
  ru — ожидаемый текст. Прежние тесты — с `'uk'`.

Остались uk (не витрина или по решению): `SEO_DEFAULTS`/`AUTO_DESC_DEFAULT` (запасные шаблоны,
ru — из глобала `seo`); `promParams` «Стан» (нет ru в YML); фиды Google, KeyCRM, остатки KeyCRM;
названия списков GA4 (`analytics-lists`, «Підказки пошуку»); тексты менеджеру и Telegram (leads,
checkout) и назначение платежа monoPay; подписи админки и импорта (review, lifecycle, discount,
keycrm-issue, hours, gtm, spec-values/derive, product-import, client-* скрипты);
`AVAILABILITY_LABEL` (на витрине не выводится); `pricePhrase` `uk-UA` — только разделитель разрядов;
`description.ts` `BARE_LABELS`, «стан» в карточке, order-cancel — ключи сравнения, не показ.
`legal/pages.ts` уже по локали.

## Шаг 2. Ссылки из Payload на /ru

`localizeHref(href, locale)` (`src/lib/locale-href.ts`): на ru к пути `/…` добавляется `/ru`;
внешние, `//`, `#`, `tel:`, `mailto:`, уже `/ru…`, `/api`, `/admin`, `/_next` и файлы — как есть; uk — как есть.
`socialHrefFor` = `socialHref` + `localizeHref`. Через неё: «Текстовий заклик» (кнопка и ссылка),
«Гарячі пропозиції» (своя `withPrefix` убрана), «Що ще робимо», ссылки RichText (товар, быстрый
просмотр, юр. страницы), футер (Prom/OLX, соцсети), шапка (Telegram/Viber), «Контакти», блок Telegram.
Вакансии ссылок из Payload не выводят; `banners` на витрине не рендерятся. Тесты — `locale-href.test.ts`,
`RichText.test.ts`.

## Шаг 3. media.alt

`scripts/seed/ru/content/media.json` — id 40/41/42 прода (ворота, СТО, разборка). Проверено локально:
запись → ru есть, uk и файл не тронуты → `--revert` вернул. Видео-alt «Пікап на бездоріжжі» на
витрине не выводится — не включён.

## Шаг 4. check:ru

`UK_PLAIN` — «Б/в», «Новий», «днів», «та», «або», «Стан:», «роки» целым словом без учёта регистра;
слово с і/ї/є/ґ не считается дважды. `ALLOW` — одна запись: русское «та» перед «же / самая / сторона /
часть / деталь / модель» («именно та деталь» в оферте); такие находки пишутся в CSV как `allowed` с
причиной и в сводку не входят. Прогон по проду (старый код) — +74 «б/в» в авто-описании и description.

## Шаг 5. Украинская витрина — одна прод-сборка

`pnpm build` HEAD `c2bf50f` в worktree вне репо (4,8 мин, без OOM) → `pnpm start`, фото — `MEDIA_DIR`.
48 кадров `scripts/shot-ru4.mjs` (19:00 Киева; эталон `docs/stages/ru4/after` — тоже после 15:00)
→ `compare-ru4.mjs`: **46/48 — 0 px**; `contacts-390/1280` — 2676 px, только строка «зараз відкрито»
(эталон днём: «Зараз відкрито, працюємо до 18:00», сейчас «Зачинено, відкриємось завтра о 9:00» —
зависит от времени, не от кода); с закрытой строкой — 0 px. Пары — `contacts-*-status.png` здесь.
Сами 48 кадров в репо не кладутся (`docs/stages/ru5b/after`, 43 МБ, лежат локально).
uk title/description — юнит-тестами шага 1 (решение владельца: без второй сборки).

На той же сборке `check:ru` по локальной базе: «N деталі», «Стан: Б/в», «Розташування: передня…» — 0;
на /ru «Стан: Б/у», «14 дней», «190 деталей», позиция — ru. Остальное uk на локальной /ru — данные
локальной базы без ru-записей пакетов 2–3, не код.

## Шаг 6. visibility-guard

Тест читает синхронно все .ts/.tsx в `src` (456 файлов, 2,4 МБ). Отдельно — 0,13 с, в полном прогоне —
0,55 с, с параллельными tsc и eslint — 1,5 с, раз в `pnpm quality` — 5,2 с (лимит 5 с). Сети, БД и
ожидания нет — только нагрузка на CPU; таймаут этого теста — 15 с (согласовано владельцем).

## Проверка

Шаги `pnpm quality` кроме build: generate:types, lint (0 ошибок, 3 прежних предупреждения), typecheck, test 1693/1693 (152 файла), tokens:check, check:literals, check:container, check:migrations, check:env — зелёные. Прод-сборка — шаг 5.

## Что сделать владельцу на проде

1. Deploy (после зелёного CI).
2. `docker exec "$WK_PROD" pnpm apply:ru-content` — план: ожидается 3 поля `media.alt`; затем то же с `--write`.
3. `pnpm check:ru --origin=https://dlsautorozborka.com` — ждём 0 «деталі»/«днів»/«Б/в»/позиций и 0 ссылок без `/ru`;
   остаются «3-і» (токен с цифрой) и реквизиты ФОП.
