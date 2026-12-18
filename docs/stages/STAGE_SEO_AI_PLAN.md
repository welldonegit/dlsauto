# Этап «SEO и ИИ» — план (14.12)

Промпт — `STAGE_SEO_AI_PLAN_PROMPT.md`. Код приложения не менялся. Аудит — на прод-образе
`HEAD` (`git archive | docker build --target web`) с копией базы `dlsauto_seo` (миграции
партии 26 уже стояли), `SITE_ENV=production`; копия и образ удалены. Источники прочитаны
14.12; где страница не открылась или правило не найдено — так и написано.

## 1. Что сделано и чем проверено

| Что | Где | Подтверждено прогоном |
|---|---|---|
| robots по окружению: prod — открыт, закрыты `/admin`, `/api/` (кроме `/api/media/`), поиск, чекаут, заказ, Обране, `/feeds/`; иначе `Disallow: /` + `X-Robots-Tag: noindex` | `src/app/robots.ts`, `src/middleware.ts` | да, локальная прод-сборка (8a, и сегодня); на боевом домене — нет |
| Карта сайта: 4 шарда `/sitemap/<id>.xml`, uk/ru/x-default, все шарды в robots | `src/app/sitemap.ts` | да, `check:seo` (8a, 8c, сегодня) |
| hreflang uk/ru/x-default, self-canonical, `?page=N` со своим canonical | `src/lib/meta.ts` | да, `check:seo` (только uk-страницы) |
| title/description из шаблонов global `seo` (uk/ru), ручные `seoTitle` | `src/lib/seo/templates.ts` | да, `check:seo` (длины, уникальность title) |
| schema.org: Product+Offer (price, UAH, itemCondition, availability), BreadcrumbList, ItemList, FAQPage (главная), Organization, AutoPartsStore | `src/lib/seo/jsonld.ts` | **только «парсится как JSON»** и юнит-тест; Rich Results Test не запускался ни разу |
| 404 + noindex на несуществующее (uk, ru); 308 на смену артикула/slug и на хвостовой `/`; 307 на «тип + модель» с 0 товаров | страницы, `previousSkus` | 404 — `check:seo`; 308/307 — вручную (8a, 8c). `check:seo` редиректы не проверяет |
| Фид Google (RSS `g:`) и Prom (YML) по секретной ссылке | `src/app/feeds/[platform]/[file]` | XML валиден на сборке; ответ 200 живого маршрута с ключом, Merchant Center и пробный импорт Prom — **не делались** |

**Числится готовым, но прогоном не подтверждено:** разметка по правилам Google (не JSON-парсинг, а Rich Results Test); фиды в кабинетах; robots/canonical на боевом домене; отчёт 8c пишет «301 корректны» — на деле 308 и 307, и `check:seo` их не проверяет.

## 2. Аудит (прод-образ, 1338 индексируемых uk-страниц, 1179 видимых товаров)

`pnpm check:seo`: все 1338 страниц — 200, title ≤60 и уникальны (1338/1338), description ≤160, self-canonical, hreflang, один H1, JSON-LD парсится; 404-пробы и `?page=2` — зелёные. **Красное одно:** карта сайта отдаёт 1342 адреса, проверка ждёт 1338 — 4 адреса вакансий (`/vacancies`, 3 вакансии) не внесены в её ожидаемый список с 08.12. Это долг проверки, не сайта.

**Мешает индексации** — ничего не найдено. Риски — только в день переезда (§3).

**Портит сниппет (по важности):**
1. **Русская версия отдаёт украинские title/description.** Все поля global `seo` в ru — копия uk (сверено SQL: `home_title`, `category_title`, авто-описание ru = uk). Пример: `/ru/brand/ford` — «Запчастини Ford б/в — DLSAuto». Шаблон авто-описания ru не пустой — он **украинский**, поэтому описание товара на `/ru` тоже украинское. 160 товаров имеют ru-название = uk.
2. **Дубли description:** 61 группа на 134 страницах (обход всех адресов карты). Главный источник — товары без модели («Диски. Б/в. 4 000 ₴ Запоріжжя…» ×4): шаблон `{partType} {position} на {brand} {model} …` без модели схлопывается. `check:seo` дубли description не ловит.
3. **Названия без модели:** 206 видимых товаров, в uk-названии которых нет имени модели; 38 товаров без модели вовсе. В title модель не попадает (шаблон `{name} · {sku}`).
4. Одинаковые названия: 85 групп / 207 товаров (title различает артикул — дублей title нет).

**Косметика:** товаров без фото — 0 (по связям в БД); `/404` опубликована как страница (безвредно, 8b №2); `Host:` в robots Google не поддерживает (поле вне списка [спецификации](https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec)) — игнорируется, вреда нет.

**Нет в разметке (для merchant listings Google рекомендует):** `shippingDetails`, `hasMerchantReturnPolicy` (у Offer или у Organization), `priceValidUntil`, `seller`; нет `WebSite`. Правила: [merchant listing](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing), [product](https://developers.google.com/search/docs/appearance/structured-data/product) — «Providing both structured data on web pages and a Merchant Center feed maximizes your eligibility».

## 3. Переезд на основной домен

Stage никогда не индексировался (robots `Disallow` + noindex + пароль), поэтому это **не перенос сайта** в смысле Google, а первое открытие. Инструмент «Смена адреса» не нужен ([site move](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes): нужен при переезде между доменами уже индексированного сайта).

**Обязано измениться в момент переезда (всё — переменными, код уже готов):**
- `SITE_ENV=production` и боевой `DOMAIN` в наборе prod → robots открыт, `X-Robots-Tag` снят; canonical, hreflang, карта сайта, OG, schema.org, фиды берут адрес из `getSiteUrl()` — проверено сегодня на `dlsauto.test`.
- **www.** Роутер prod — только `Host(${DOMAIN})`; `www.<домен>` не обслуживается. Нужен 308 `www → без www` (правило Traefik или Cloudflare Redirect Rule) и сертификат на www. Google: постоянные редиректы 301/308, без цепочек, по возможности «no more than 3» ([site move](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes)).
- http → https — проверить на боевом домене одним запросом (DEPLOY §4).
- Basic auth на prod не включать; «Don't forget to remove any noindex or robots.txt blocks that were only needed for the migration» (там же).

**Первый час:** `/robots.txt` (prod-вариант, шарды на боевом домене); `/sitemap/0.xml` — 200, адреса боевые; страница товара — canonical/hreflang/OG боевые; `www` и `http` → 308 на канон; 404 на мусорный адрес; фиды с ключом — 200; Search Console → URL Inspection одной страницы товара.
**Первая неделя:** отчёт «Страницы» в Search Console (рост проиндексированных, причины исключения); карта сайта «Успешно»; Merchant Center — диагностика фида; логи web — доля запросов роботов и время ответа (§6).
**Stage после переезда:** по DEV_CONTEXT §2 после запуска на сервере остаётся только прод — убрать набор stage и DNS-запись `stage.`; пока жив — оставить пароль и noindex как есть.

## 4. Список запуска (кто делает)

| Шаг | Владелец руками | Код |
|---|---|---|
| Search Console: ресурс «Домен» (DNS TXT), отправка 4 шардов карты | да | — (шарды уже в robots) |
| URL Inspection 3–5 страниц (товар, категория, модель, «тип+модель») | да | — |
| [Rich Results Test](https://search.google.com/test/rich-results): товар в наличии, проданный, главная, «Контакти» | да | исправления по итогам — сессия С1 |
| Merchant Center: Украина есть в списке («Ukraine † — UAH», Shopping tab доступен, [answer/160637](https://support.google.com/merchants/answer/160637)); подтвердить домен, добавить фид по секретной ссылке, бесплатные объявления | да | — (фид готов); исправления по диагностике |
| Google Business Profile (Запоріжжя) — Google: «Merchant Center … and Google Business Profiles can help your products … be visible in both AI responses and other Google Search results» ([AI features](https://developers.google.com/search/docs/appearance/ai-features)) | клиент/владелец | — |
| Bing Webmaster Tools: импорт из Search Console, карта сайта | да | — |
| IndexNow (Bing, Naver, Seznam, Yandex, Yep; Google в списке нет — [indexnow.org](https://www.indexnow.org/)) | — | **не берём сейчас**: каталог ~1,2 тыс. адресов, карта сайта достаточно; вернуться, если Bing будет отставать |

**Какая разметка что даёт:** Product/Offer — карточки товара в выдаче и merchant listings (при полном наборе полей); BreadcrumbList — путь в сниппете; Organization — логотип/данные организации. Правила Google для FAQPage, отзывов о собственной организации и WebSite/SearchAction в этой сессии **не прочитаны** (страницы не открывались) — сверить в С1 до правок, не по памяти.

## 5. ИИ-поиск

По [гиду Google](https://developers.google.com/search/docs/appearance/ai-features): чтобы попасть в AI Overviews / AI Mode, страница должна быть «indexed and eligible to be shown in Google Search with a snippet»; «You don't need to create new machine readable files, AI text files, markup, or Markdown»; llms.txt — «Google Search ignores them»; «There's no requirement to break your content into tiny pieces»; «there's no special schema.org markup you need to add». Управление — `nosnippet`/`max-snippet`/`data-nosnippet` и настройка Search Console ([gen-ai controls](https://developers.google.com/search/docs/fundamentals/gen-ai-controls)); `Google-Extended` на поиск не влияет.
Другие: ChatGPT показывает в поиске сайты, открытые для `OAI-SearchBot` («Sites that are opted out of OAI-SearchBot will not be shown in ChatGPT search answers», [OpenAI bots](https://developers.openai.com/api/docs/bots)); ChatGPT Shopping — «currently live for ChatGPT users in the U.S.» ([merchants](https://chatgpt.com/merchants)) — для нас не применимо. Perplexity — `PerplexityBot` для поиска ([bots](https://docs.perplexity.ai/guides/bots)). Официальных советов Bing по Copilot прочитать не удалось (страницы Bing не отдали текст).

**Вывод:** на ИИ-поиск работает то же, что на обычный: индексация, сниппет, полные данные товара, Merchant Center, Business Profile. **Есть:** индексируемые страницы, описания, разметка товара, фид. **Не хватает:** русских SEO-текстов (§2.1), полей разметки доставки/возврата, кабинетов (§4). **Не делаем:** llms.txt, markdown-версии, дробление текстов, «особую» разметку.

## 6. ИИ-роботы и нагрузка

| Владелец | Поиск | Обучение | По запросу пользователя | robots.txt | Crawl-delay |
|---|---|---|---|---|---|
| Google | Googlebot | `Google-Extended` (токен, не робот) | — | «always obey» | не поддерживает ([spec](https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec)) |
| Bing | bingbot | — | — | читает | да, 1–30 с ([блог 2012](https://blogs.bing.com/webmaster/2012/05/03/to-crawl-or-not-to-crawl-that-is-bingbots-question)) |
| OpenAI | OAI-SearchBot | GPTBot | ChatGPT-User («robots.txt rules may not apply») | — | не найдено |
| Anthropic | Claude-SearchBot | ClaudeBot | Claude-User | «honoring … robots.txt» | **да** ([support](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler)) |
| Perplexity | PerplexityBot | — | Perplexity-User («generally ignores robots.txt») | — | не найдено |
| Apple | Applebot | `Applebot-Extended` (токен) | — | соблюдает | «does not follow crawl-delay» ([119829](https://support.apple.com/en-us/119829)) |
| Amazon | Amzn-SearchBot | Amazonbot | Amzn-User | соблюдает | «do not support» ([amazonbot](https://developer.amazon.com/amazonbot)) |
| Meta | meta-webindexer | meta-externalagent | meta-externalfetcher («may bypass») | — | не найдено ([crawlers](https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/)) |
| DuckDuckGo | DuckAssistBot | — | — | отказ через robots | не найдено |
| Mistral | MistralAI-Index | MistralAI-Training | MistralAI-User | — | не найдено ([robots](https://docs.mistral.ai/robots)) |
| Common Crawl | — | CCBot (открытый архив) | — | отказ через robots | не найдено |

**robots.txt под «пускаем всех»:** текущий уже такой — группа `User-agent: *` действует на всех роботов без своей группы; отдельные группы по роботам не нужны. `Crawl-delay` **не добавлять**: его соблюдают только Anthropic и Bing, а у Bing он замедлит индексацию. `Content-Signal` (предложение Cloudflare, «preferences; they are not technical countermeasures», [блог](https://blog.cloudflare.com/content-signals-policy/)) — по желанию владельца, см. вопрос 3.

**Защита от перегрузки — способы:**
- *robots.txt* — бесплатно, но роботы «по запросу пользователя» его не обязаны соблюдать, Crawl-delay — 2 владельца из 11. Нагрузку не ограничивает.
- *Ответ 429/503 с Retry-After* — Google снижает частоту, «not … longer than 1-2 days» ([reduce crawl rate](https://developers.google.com/search/docs/crawling-indexing/reduce-crawl-rate)); это аварийная мера, не постоянная.
- *Traefik RateLimit* по IP, в памяти одного экземпляра ([docs](https://doc.traefik.io/traefik/reference/routing-configuration/http/middlewares/ratelimit/)). Плюс: бесплатно, на нашем сервере. Минус: за прокси Cloudflare все запросы придут с IP Cloudflare — нужен `ipStrategy.depth`/заголовок; риск отрезать Googlebot и покупателей за общим NAT; верифицированных роботов не различает.
- *Cloudflare Free, прокси (оранжевое облако)*: DDoS, CDN для статики и фото, 1 правило rate limiting (окно 10 с, поля Path и **Verified Bot** — можно исключить проверенных роботов; «Applying rate limiting rules to verified bots might affect SEO», [docs](https://developers.cloudflare.com/waf/rate-limiting-rules/)), политика ИИ-роботов по умолчанию «Allow» ([AI crawler policies](https://developers.cloudflare.com/bots/additional-configurations/block-ai-bots/)). Минусы: реальный IP клиента — из `CF-Connecting-IP` (наш `CLIENT_IP_HEADER`), Bot Fight Mode **не включать** («may challenge API … traffic», обойти правилами нельзя — [free bots](https://developers.cloudflare.com/bots/get-started/free/)). Цена 0.
- *Кэш HTML на краю* — страницы у нас динамические (ADR 0008), кэш HTML в Cloudflare требует правила кэша и заголовков; до этапа 9 (Cache Components) не трогать.
- **Есть сейчас:** лимит частоты в памяти процесса — только на заказы и формы (`src/lib/rate-limit.ts`), на страницы его нет; кэш данных `unstable_cache` (горячая страница не ходит в БД).

**Рекомендация (одна):** при переезде включить прокси Cloudflare Free (DNS уже в Cloudflare, DEPLOY §4) + `CLIENT_IP_HEADER=CF-Connecting-IP` + одно правило rate limiting на HTML-пути с исключением Verified Bot, порог — по замеру. Почему: единственный вариант, который снимает с сервера фото и статику, различает проверенных роботов и стоит 0; Traefik-лимит без различения роботов опаснее для SEO.
**Замер, не роняя stage:** прод-образ локально (как в этом аудите) или в отдельном наборе на сервере в тихие часы, с копией базы; нагрузка — повтор адресов карты сайта с растущей частотой (готовый инструмент вроде k6 в Docker-образе, без зависимостей в репо); смотреть p95 ответа и CPU/память web и Postgres; цель — частота, при которой p95 < 1 с. Порог правила — ниже найденного предела.

## 7. Cloudflare Agent Readiness ([блог](https://blog.cloudflare.com/agent-readiness/), [скан](https://isitagentready.com/))

| Проверка | Брать? | Почему / работа |
|---|---|---|
| robots.txt, sitemap | есть | — |
| Правила ИИ-роботов в robots | есть (`*`) | — |
| Content Signals | по решению (вопрос 3) | одна строка в `robots.ts` |
| Link headers (RFC 8288), API Catalog, OAuth discovery/Protected Resource, Auth.md | нет | публичного API для агентов нет |
| Markdown по `Accept: text/markdown` | нет | Google: markdown не нужен; заметная работа |
| llms.txt | нет (скан по умолчанию не проверяет) | Google игнорирует |
| Web Bot Auth, MCP Server Card, A2A, Agent Skills, WebMCP, ARD, DNS-AID, Poppy | нет | для магазина без API пользы нет |
| Commerce (x402, ACP, UCP, MPP) | нет | не входят в оценку; ChatGPT Shopping — только США |

Скан делает запросы к сайту из интернета — stage под паролем просканировать корректно нельзя (о закрытых сайтах в документации ничего). Скан — после запуска, одним прогоном, для справки.

## 8. Содержимое

- **До запуска (код):** шаблон description товара без модели → не схлопывать в «Диски. Б/в. …» (С1).
- **До запуска (код):** пока выключен «Показувати перемикач мови», русская версия закрыта от индексации (решение 5, С1).
- **После запуска:** ru-шаблоны global `seo` (title/description всех типов, авто-описание) на русском — вместе с полным переводом русской версии (ROADMAP); тексты — в админке (правило проекта: тексты — в Payload). ru-названия = uk (160) — там же.
- **После запуска, по данным Search Console:** названия без модели (206) — клиент правит импортом; SEO-тексты категорий и моделей (ROADMAP этап 8) — по запросам, которые покажет Search Console, а не заранее.
- **«Тип + модель» (8c):** 90 страниц ≥3 товаров в индексе; ссылок на них со страницы модели нет (8c, остаток) — решать после данных Search Console.

## 9. Сессии

Правлено по решениям владельца 15.12 (§10).

| # | Когда | Что | Проверка | Нужно |
|---|---|---|---|---|
| С1 ✅ сделана 15.12 (`STAGE_SEO_AI_C1_REPORT.md`) | до переезда | `check:seo`: вакансии в ожидаемый список, дубли description, редиректы (308 артикул/слеш, 307 «тип+модель» с 0 товаров), выборка ru-страниц; **закрытие `/ru`** (решение 5): при выключенном «Показувати перемикач мови» — ни одного ru-адреса в карте сайта, hreflang на ru и x-default не выводится, на `/ru` — noindex; при включённом — как сейчас; привязка к существующей настройке, новых полей нет; `check:seo` проверяет оба состояния. Разметка: `seller`; шаблон description без модели; отчёт 8c — «301» → 308/307. `shippingDetails` — **не делать** (решение 6). **Rich Results Test — до запуска:** инструмент Google принимает код страницы; в отчёте С1 — готовые шаги для владельца (какие страницы, откуда взять код) и правки по итогам | «с прогоном» — `check:seo` на прод-образе с копией базы | — |
| С1б | после ответа клиента | `hasMerchantReturnPolicy`, 14 дней, уровень Organization — отдельным шагом | `check:seo` + Rich Results Test по коду страницы | ответ клиента получен 16.12 — шаг разблокирован, не сделан |
| С2 | до переезда | www → без www, 308 (Traefik), чек-лист дня переезда в DEPLOY, `CLIENT_IP_HEADER` под Cloudflare | «сделай и всё» + проверка на прод-образе | — |
| С3 | до переезда | **одна сессия:** (а) замер нагрузки коротко — один прогон на локальном прод-образе с копией базы, итог — порог правила Cloudflare; (б) репетиция прокси Cloudflare на stage (`stage.<домен>` в том же Cloudflare): сертификаты, `CLIENT_IP_HEADER=CF-Connecting-IP`, вебхуки KeyCRM и monoPay, загрузка архивов импорта частями, фото, лимиты заявок; итог — проверенный список включения для С4 | (а) «с прогоном», не на stage; (б) «с прогоном» на stage | окно для замера, владелец в Cloudflare/Dokploy |
| С4 | день переезда | переменные prod, включение прокси Cloudflare и правила — **только по проверенному в С3 списку**, первый час (§3) | «с прогоном» на боевом домене | владелец в Dokploy/Cloudflare |
| С5 | неделя после | Search Console, Merchant Center, Bing, скан Agent Readiness; правки по диагностике | по отчётам кабинетов | доступы владельца |
| — | после запуска | полный перевод русской версии, ru-тексты `seo`, ru-названия = uk (ROADMAP) | — | — |

**До переезда, чтобы в день переезда только включить:** С1–С3; DNS в Cloudflare уже заведён; кабинеты Search Console/Merchant Center можно создать заранее (подтверждение домена DNS-записью не открывает индексацию).

## 10. Решения владельца (15.12)

1. **Возврат в разметке** (`hasMerchantReturnPolicy`, 14 дней, уровень Organization) — **да, но после ответа клиента**, кто оплачивает обратную доставку. До ответа — не делать (С1б).
2. **Канонический хост** — **без www, 308 с www** (С2).
3. **Content-Signal** — **не добавлять.**
4. **«Тип + модель» с 0 товаров** — **оставить 307**, отчёт 8c поправить (С1).
5. **ru-тексты SEO до запуска не пишем.** Пока в настройках выключено «Показувати перемикач мови», русская версия закрыта от индексации: адресов `/ru` нет в карте сайта, hreflang на ru и x-default не выводится, на страницах `/ru` — noindex. Переключатель включён — всё как сейчас. Привязка к существующей настройке, новых полей нет (С1). Полный перевод русской версии — после запуска (как в ROADMAP); пункты про ru-шаблоны и «ru-название = uk» перенесены в «после запуска» (§8, §9).
6. **`shippingDetails`** — **не указывать.**
7. **Прокси Cloudflare Free** — **да, но не впервые в день переезда:** репетиция на stage (`stage.<домен>` в том же Cloudflare) до переезда — сертификаты, `CLIENT_IP_HEADER=CF-Connecting-IP`, вебхуки KeyCRM и monoPay, загрузка архивов импорта частями, фото, лимиты заявок (С3). В день переезда — только включить проверенное (С4).
8. **IndexNow** — **не подключать.**
