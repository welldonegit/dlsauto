# Генератор фидов — часть 2: отчёт

Дата: 03.12.2026. Промпт — `STAGE_FEEDS_2_PROMPT.md`.

## Сделано

- Ссылки `/feeds/prom/<ключ>.xml` и `/feeds/google/<ключ>.xml` (`src/app/feeds/[platform]/[file]/route.ts`): неверный/незаданный ключ, чужая платформа, другое расширение → 404; ключ сравнивается за постоянное время (sha256 + `timingSafeEqual`); `X-Robots-Tag: noindex`; `/feeds/` — в `Disallow` прод-robots.txt; `?download=1` — вложение. Cookies/headers не читаются, `connection()` — без пререндера на сборке.
- Фид Prom (`src/lib/feeds/prom.ts`, `src/integrations/prom/yml.ts`, `feed-maps.ts`): состав, поля, группы и рубрики — по промпту. Группы: 31 группа + «Корневая группа» (145678649) из выгрузки 20.11, модель → группа обратным чтением таблицы Р60. Рубрики: все 107 типов справочника (106 по таблице + «Міст у зборі» по расположению).
- Фид Google (`src/lib/feeds/google.ts`, `src/integrations/google/merchant.ts`).
- Страница «Фіди»: адрес + «Скопіювати», «Завантажити файл», «Товарів у фіді» (эндпоинт `link-count`, только сотрудники); у KeyCRM нет ключа и даты, шаги 1 — каталог, 2 — остатки; тексты — строка + шаги + «Як це працює»; галочка групп — в одной строке с подписью.
- Тест замены кодов на реальной выгрузке — свой лимит 60 с.
- Документы: DEV_CONTEXT §4 (feeds) и §6 (адреса фидов), CATALOG_PLAN Р76 (уточнение), ROADMAP.

## Проверка

- Шаги `pnpm quality` кроме build: generate:types, lint (2 старых предупреждения в `src/lib/data/index.ts`), typecheck, test 48 файлов / 363 теста, tokens, literals, container, migrations — зелёные.
- Google по локальной БД (те же сборщики, скрипт только на чтение): **1061 товар**, 1,2 МБ, XML валиден. Prom: 0 (новых товаров нет), XML валиден.
- Живой маршрут на dev: 404 на неверный ключ / keycrm / `.json`, заголовок noindex; `link-count`: google 1061, prom 0, гость — 403.
- Ответ 200 с верным ключом на dev не снимался: ключей `prom`/`google` в БД нет, а запись временного ключа в базу владельца заблокирована. 200-ветка покрыта тестом маршрута.

### Google — три примера

```xml
<item>
  <g:id>FR06-0003</g:id>
  <g:title>Турбіна Ford Ranger 2.5 DiTC 16V / Mazda BT-50 2006–2012 4943873</g:title>
  <g:description>Турбіна для Ford Ranger 2006–2012. Підходить також на: Mazda BT-50 2006–2012. Стан: Б/в. Оригінальний номер (OEM): 4943873. Артикул: FR06-0003. Гарантія: 14 днів. Деталь на складі: Запоріжжя.</g:description>
  <g:link>http://localhost:3000/product/turbina-ford-ranger-2-5-ditc-16v-mazda-bt-50-2006-2012-4943873-FR06-0003</g:link>
  <g:image_link>http://localhost:3000/api/media/file/prom-2709167861-0.jpg</g:image_link>
  <g:additional_image_link>…-1.jpg … -4.jpg (4 шт.)</g:additional_image_link>
  <g:availability>in_stock</g:availability>
  <g:price>5589.00 UAH</g:price>
  <g:condition>used</g:condition>
  <g:product_type>Навісні агрегати &gt; Турбіна</g:product_type>
  <g:brand>Ford</g:brand>
  <g:mpn>4943873</g:mpn>
</item>
<item>
  <g:id>TD-0006</g:id>
  <g:title>Диски r16 6x139.7 Toyota Hilux</g:title>
  <g:description>Диски r16 6x139.7 Toyota Hilux. Стан: Б/в. Артикул: TD-0006. Гарантія: 14 днів. Деталь на складі: Запоріжжя.</g:description>
  <g:link>http://localhost:3000/product/dysky-r16-6x139-7-toyota-hilux-TD-0006</g:link>
  <g:image_link>http://localhost:3000/api/media/file/prom-2822272205-0.jpg</g:image_link>
  <g:additional_image_link>…-1.jpg … -5.jpg (5 шт.)</g:additional_image_link>
  <g:availability>in_stock</g:availability>
  <g:price>11000.00 UAH</g:price>
  <g:condition>used</g:condition>
  <g:product_type>Шини та диски &gt; Диски</g:product_type>
</item>
<item>
  <g:id>ACT06-0001</g:id>
  <g:title>Бампер передній SsangYong Actyon 2006-2012 7871131001</g:title>
  <g:description>Бампер для SsangYong Actyon 2006–2011. Розташування: передня. Стан: Б/в. Артикул: ACT06-0001. Гарантія: 14 днів. Деталь на складі: Запоріжжя.</g:description>
  <g:link>http://localhost:3000/product/bamper-perednii-ssangyong-actyon-2006-2012-7871131001-ACT06-0001</g:link>
  <g:image_link>http://localhost:3000/api/media/file/prom-3100989299-0.jpg</g:image_link>
  <g:additional_image_link>…-1.jpg … -3.jpg (3 шт.)</g:additional_image_link>
  <g:availability>in_stock</g:availability>
  <g:price>16000.00 UAH</g:price>
  <g:condition>used</g:condition>
  <g:product_type>Кузовні деталі &gt; Бампер</g:product_type>
</item>
```

### Prom — offer тестового нового товара (без БД, сборщик фида)

```xml
<category id="145787767">Ford ranger / Mazda BT-50 06-12p</category>
…
<offer id="FR06-0200" available="true" selling_type="r">
  <name>Турбина Ford Ranger 2.5 DiTC / Mazda BT-50 2006–2012 4943873</name>
  <name_ua>Турбіна Ford Ranger 2.5 DiTC / Mazda BT-50 2006–2012 4943873</name_ua>
  <categoryId>145787767</categoryId>
  <portal_category_id>341524</portal_category_id>
  <price>5589</price>
  <currencyId>UAH</currencyId>
  <quantity_in_stock>1</quantity_in_stock>
  <picture>https://dlsauto.example/api/media/file/new-1.jpg</picture>
  <picture>https://dlsauto.example/api/media/file/new-2.jpg</picture>
  <vendorCode>FR06-0200</vendorCode>
  <mpn>4943873</mpn>
  <description><![CDATA[<p>Турбіна для Ford Ranger 2006–2012. Підходить також на: Mazda BT-50 2006–2012. Стан: Б/в. Оригінальний номер (OEM): 4943873. Артикул: FR06-0200. Гарантія: 14 днів. Деталь на складі: Запоріжжя. Відправляємо Новою поштою та Delivery по всій Україні; замовлення до 15:00 — відправка того ж дня.</p>]]></description>
  <description_ua><![CDATA[<p>…то же, uk…</p>]]></description_ua>
  <regions><region>Запоріжжя</region></regions>
  <keywords>турбина форд рейнджер</keywords>
  <keywords_ua>турбіна форд рейнджер, ranger турбіна</keywords_ua>
  <param name="Стан">Б/в</param>
  <param name="Тип техніки">Легковий автомобіль</param>
</offer>
```

## Решения по ходу и замечания

- Цена — как на сайте: `price` — цена покупателя, зачёркнутая выводится из `discountPercent` (Prom `oldprice`, Google `price` + `sale_price`). В FEEDS_MAPPING §1.1 формула была обратная (`price × (1 − d)`).
- Prom без фото — не отдаётся (Р76, промпт фото не упоминал).
- Группа новых дисков/шин/КПП — по модели, а не в категорийных группах Prom («Диски и резина» и т. п.): промпт задаёт только «модель → группа».
- «Корневая группа» в выгрузке не на вкладке групп — инструмент «Заміна кодів» её `Ідентифікатор_групи` не проставит; поведение Prom на `categoryId=145678649` проверить на пробе.
- Дата «нові з» оставлена только у Prom (Google её не использует). Строка шапки «Фід не змінює наявність» убрана: по Р74 фид Prom несёт наличие новых товаров.
- Basic auth стейджа закрывает и `/feeds/` — Prom/Google по ссылке на стейдже не пройдут (исключение — отдельный вопрос).
- Скриншот страницы «Фіди» не снят: в devcontainer нет Chromium для Playwright. Проверено по серверному HTML.

## Проверить руками

1. «Фіди» → «Створити ключ» у Prom и Google → открыть ссылку: валидный XML, число как на странице; «Скопіювати», «Завантажити файл».
2. Вид карточек и галочки групп в браузере.
3. После деплоя: проба фида Prom на 1–2 новых товарах (группа, рубрика, наличие), Google — диагностика Merchant Center.
