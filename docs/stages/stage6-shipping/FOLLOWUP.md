# Доставка — доводка после подключения (отчёт)

Дата: 2026-12-01.

## 1. Прод-сборка «подвисала» — причина и фикс

**Причина (не среда).** Прошлый отчёт списал зависание на «инфра-особенность standalone».
На деле воспроизводится детерминированно и зависит только от того, как запущен сервер:

| Запуск standalone | `/`, `/catalog`, `/checkout` | `/api/shipping/*` |
|---|---|---|
| `HOSTNAME=::` (dual-stack) | 200 | 200 |
| `HOSTNAME=127.0.0.1` (IPv4-only) | **таймаут/висит** | 200 |

Next в `output: standalone` обрабатывает i18n-rewrite uk-страниц (`/` → `/uk`, `/catalog` →
`/uk/catalog`) через **внутренний self-proxy на `localhost`**. В этом контейнере `localhost`
резолвится в IPv6 `::1` раньше IPv4 (`getent ahosts localhost` → `::1` первым), а `::1` без
слушателя — чёрная дыра. Поэтому при IPv4-only биндинге self-proxy не коннектится и рендер
страницы висит, тогда как API-роуты (matcher middleware исключает `api`/`admin`/`_next`)
proxy не проходят и отвечают мгновенно. Подтверждено strace: на каждый запрос страницы —
`connect(::1:3000)=EINPROGRESS` + `connect(127.0.0.1:3000)`; под `HOSTNAME=::` ни одного
подвисшего self-коннекта, страницы 200. Это ровно тот случай, что уже зафиксирован в
`RENDER_SPIKE_REPORT.md` (сервер **обязан** слушать dual-stack).

`dns.setDefaultResultOrder('ipv4first')` проблему **не** снимает (проверено: self-proxy всё
равно висит), поэтому единственный надёжный фикс — **dual-stack binding**.

**Фикс.**
- Прод (Docker) уже биндит `HOSTNAME=::` (Dockerfile) — прод-образ не затронут.
- Для локального запуска прод-сборки добавлен скрипт **`pnpm serve`**: копирует статику в
  standalone и запускает его `HOSTNAME=:: node .next/standalone/server.js`. Это единственная
  правильная команда для прогона прод-сборки/`check:seo` локально (`next start` со standalone
  не работает).

**Таймауты на внешние запросы при рендере.** Все внешние вызовы интеграций идут через
`src/integrations/http.ts` → `requestJson`, у которого есть `AbortController` с
`timeoutMs` (10 с) + ретраи. Провайдеры доставки (Нова пошта/Delivery) на уровне страницы
**не** вызываются (страница читает только `isConfigured()` — без сети); их справочники
дёргает API-роут `/api/shipping/*`. Так что ни один запрос к внешнему сервису при рендере
страницы не остаётся без таймаута.

**Подтверждение:** на прод-сборке (`pnpm serve`, dual-stack) главная, каталог, товар и
чекаут открываются (200); **`pnpm check:seo` зелёный — 1338/1338** (200 + H1 + canonical +
uk/ru/x-default hreflang, уникальные title/description, валидный JSON-LD, sitemap сходится).

## 2. Подсказки города — с клавиатуры

`CityField` (combobox) получил полную клавиатурную навигацию, вёрстка не менялась:
- **↓/↑** двигают активную опцию, **Enter** выбирает её (и не сабмитит форму), **Esc**
  закрывает список.
- aria: `role="combobox"` + `aria-autocomplete="list"` + `aria-expanded` + `aria-activedescendant`
  на инпуте; у опций `role="option"` + `id` + `aria-selected`.
- Активную опцию подсвечивает тот же фон, что и `:hover` (добавлен селектор
  `button[data-active='true']` рядом с `button:hover` — без изменения раскладки).

Проверено Playwright на `/checkout` (390 px, ввод с клавиатуры):
`aria-expanded=true`, после 2×↓ `aria-activedescendant=co-city-opt-1` и `aria-selected=true`,
Enter подставил город и открыл нативный селект відділень, Esc закрыл список (`aria-expanded=false`).
Скриншот: `compare/np-city-keyboard-390.png`.

## 3. Подпись под «Оплата при отриманні»

`payCodCond` заменён в словарях:
- uk: `Оплата на пошті або готівкою при самовивозі`
- ru: `Оплата на почте или наличными при самовывозе`

(Было «До 5 кг — без передплати…», вводило в заблуждение — покупатель не знает вес детали.)

## 4. PDF документации

`docs/integrations/API_Delivery_v3_5_3.pdf` закоммичен обычным файлом (LFS в репо
ограничен только `docs/design-export/**`, PDF под него не попадает).

## Коммиты (по пункту)
- п.1 `fix(serve): dual-stack standalone launch; document the render-hang cause`
- п.2 `feat(checkout): keyboard navigation + aria for the city combobox`
- п.3 `feat(i18n): clearer cash-on-delivery caption`
- п.4 `docs(integrations): add Delivery API v3.5.3 PDF`
