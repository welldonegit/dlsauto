# STAGE_RU_3 — типы деталей на русском: отчёт

Промпт — `docs/stages/STAGE_RU_3_PROMPT.md`. Проверки — на копии прода (дамп
`dls-prod-2026-12-20-2154`, снят до записи пакета 2 на проде), dev-сервер на копии.

## Коммиты

| Шаг | Коммит | Что |
|---|---|---|
| 1 | `5ce0f8e` | `partTypes.name` localized, expand-миграция, DEV_CONTEXT §4 (расхождение «локал.» / «у partTypes — нет» сведено) |
| 2 | `c680df2` | чтения названия: импорт таблицы, Prom, «Синоніми назви», сырой SQL — uk; поиск на /ru — ru + uk |
| 1b | `70fb4d2` | решение владельца 21.12: name обязательно только в uk (`partTypeNameValidate`), колонка ru — NULL; невыложенная миграция пересоздана (`20261221_073608_part_types_name_locales`) |
| 3 | `cc7e5e5` | `scripts/seed/ru/content/part-types.json` — 107 типов |
| 4 | `b6663f2` | FAQ «на моё авто»; разбор specValues → ROADMAP «Відкладене» |
| 5 | (этот) | DEV_CONTEXT §5, DEPLOY §11/§25, инструкция 06, ROADMAP, CLAUDE.md, отчёт |

## Миграция (копия прода)

up → 107 uk-названий совпали с `part_types.name` 1:1, колонка `NULL` допустим →
down → колонка как в дампе, NOT NULL, `part_types_locales` нет, записи в журнале
миграций нет → up снова → 1:1. Прогнано дважды (до и после правки 1b).
`check:migrations` зелёный.

## Заголовки uk до / после шагов 1–2

Сняты с dev на копии: «до» — код и схема до шага 1, «после» — шаги 1–2. 30 страниц
(каталог, 9 категорий, первые 20 страниц «тип + модель» из sitemap по алфавиту):
расхождений title и H1 — **0**.

| Страница | title | H1 | до = после |
|---|---|---|---|
| `/catalog` | Каталог запчастин — DLSAuto | Каталог запчастин | = |
| `/catalog/dvyguny` | Двигуни — вживані запчастини — DLSAuto | Двигуни | = |
| `/catalog/inshe` | Інше — вживані запчастини — DLSAuto | Інше | = |
| `/catalog/kpp-ta-rozdatky` | КПП та роздатки — вживані запчастини — DLSAuto | КПП та роздатки | = |
| `/catalog/kuzovni-detali` | Кузовні деталі — вживані запчастини — DLSAuto | Кузовні деталі | = |
| `/catalog/navisne-obladnannya` | Навісне обладнання — вживані запчастини — DLSAuto | Навісне обладнання | = |
| `/catalog/navisni-agregaty` | Навісні агрегати — вживані запчастини — DLSAuto | Навісні агрегати | = |
| `/catalog/palyvna-aparatura` | Паливна апаратура — вживані запчастини — DLSAuto | Паливна апаратура | = |
| `/catalog/pidviska-ta-khodova` | Підвіска та ходова — вживані запчастини — DLSAuto | Підвіска та ходова | = |
| `/catalog/shyny-ta-dysky` | Шини та диски — вживані запчастини — DLSAuto | Шини та диски | = |
| `/brand/bmw/x5-e53-1999/dveri` | Двері BMW X5 E53 1999–2006 б/в — DLSAuto | Двері BMW X5 E53 1999–2006 | = |
| `/brand/ford/ranger-1998/bamper` | Бампер Ford Ranger / B2500 1998–2006 б/в — DLSAuto | Бампер Ford Ranger / B2500 1998–2006 | = |
| `/brand/ford/ranger-1998/dveri` | Двері Ford Ranger / B2500 1998–2006 б/в — DLSAuto | Двері Ford Ranger / B2500 1998–2006 | = |
| `/brand/ford/ranger-1998/krylo` | Крило Ford Ranger / B2500 1998–2006 б/в — DLSAuto | Крило Ford Ranger / B2500 1998–2006 | = |
| `/brand/ford/ranger-1998/pivvis` | Піввісь Ford Ranger / B2500 1998–2006 б/в — DLSAuto | Піввісь Ford Ranger / B2500 1998–2006 | = |
| `/brand/ford/ranger-1998/pnvt` | ПНВТ Ford Ranger / B2500 1998–2006 б/в — DLSAuto | ПНВТ Ford Ranger / B2500 1998–2006 | = |
| `/brand/ford/ranger-1998/sklo` | Скло Ford Ranger / B2500 1998–2006 б/в — DLSAuto | Скло Ford Ranger / B2500 1998–2006 | = |
| `/brand/ford/ranger-2006/bort-kryshka-bahazhnyka` | Борт / кришка багажника Ford Ranger / BT-50 2006–2012 б/в… | Борт / кришка багажника Ford Ranger / BT-50 2006–2012 | = |
| `/brand/ford/ranger-2006/fara` | Фара Ford Ranger / BT-50 2006–2012 б/в — DLSAuto | Фара Ford Ranger / BT-50 2006–2012 | = |
| `/brand/ford/ranger-2006/kolinval-rozpodilchi-valy` | Колінвал / розподільчі вали Ford Ranger / BT-50 2006–2012… | Колінвал / розподільчі вали Ford Ranger / BT-50 2006–2012 | = |
| `/brand/ford/ranger-2006/krylo` | Крило Ford Ranger / BT-50 2006–2012 б/в — DLSAuto | Крило Ford Ranger / BT-50 2006–2012 | = |
| `/brand/ford/ranger-2006/reduktor-dyferentsial` | Редуктор / диференціал Ford Ranger / BT-50 2006–2012 б/в… | Редуктор / диференціал Ford Ranger / BT-50 2006–2012 | = |
| `/brand/ford/ranger-2006/ruchka-dveri` | Ручка двері Ford Ranger / BT-50 2006–2012 б/в — DLSAuto | Ручка двері Ford Ranger / BT-50 2006–2012 | = |
| `/brand/great-wall/safe-2001/dveri` | Двері Great Wall Safe 2001–2009 б/в — DLSAuto | Двері Great Wall Safe 2001–2009 | = |
| `/brand/hyundai/santa-fe-i-2000/dveri` | Двері Hyundai Santa Fe I 2000–2006 б/в — DLSAuto | Двері Hyundai Santa Fe I 2000–2006 | = |
| `/brand/hyundai/terracan-2001/dveri` | Двері Hyundai Terracan 2001–2007 б/в — DLSAuto | Двері Hyundai Terracan 2001–2007 | = |
| `/brand/jeep/compass-2011/dveri` | Двері Jeep Compass 2011–2017 б/в — DLSAuto | Двері Jeep Compass 2011–2017 | = |
| `/brand/jeep/grand-cherokee-wj-wg-1999/dveri` | Двері Jeep Grand Cherokee WJ / WG 1999–2004 б/в — DLSAuto | Двері Jeep Grand Cherokee WJ / WG 1999–2004 | = |
| `/brand/jeep/patriot-2011/dveri` | Двері Jeep Patriot 2011–2017 б/в — DLSAuto | Двері Jeep Patriot 2011–2017 | = |
| `/brand/kia/sorento-i-2002/blok-keruvannia` | Блок керування Kia Sorento I 2002–2009 б/в — DLSAuto | Блок керування Kia Sorento I 2002–2009 | = |

## Перевод 107 типов (копия)

План — 107 полей → `--write` — 107 документов, uk (название, slug, категория,
правило, флаги) = дамп, синонимы и связи без изменений → `--revert` — ru у всех 107
пустое (0/107 непустых), `/ru/brand/jeep/patriot-2011/dveri` показывает «Двері» →
сохранение типа в ru с пустым названием проходит, с пустым uk — ошибка «Наступне поле
невірне: Тип деталі» → правка uk («Двері ТЕСТ») после `--revert` сразу видна на /ru,
возвращена → `--write` → повтор плана: 0. На /ru: «Двери Jeep Patriot 2011–2017 б/у».
ru — термины «Словника перекладу» (с копии) + 17 ручных правок (Стеклоподъемник,
Стеклоочиститель, Обвес/аксессуары, Коленвал/распределительные валы, Печка,
Маслоприемник, Кондиционер, Подкачка, Насос ГУР, Стойка, Рычаг (другой), Руль,
Сцепление, Противотуманная фара, Повторитель, Обивка дверей, Сиденье).

## Разбор опций шаблонов и specValues (шаг 4)

Фильтров каталога по характеристикам нет (фасеты — категория, «Стан», «Сторона»,
видео, марка/модель). «Альтернативи» сравнивают только шины и диски — по ключу
(`tireSize`, `diameter`, `pcd`) и цифрам (`wheelKey`), не по подписи опции. Импорт
таблицы сверяет значение с uk-опцией. Ничего не ломается; на /ru значение
характеристики на странице товара — uk (на копии: 4WD, дизель, «Синя», «Чорний»).
Предложение — в ROADMAP «Відкладене».

## Что проверить руками

- После Deploy на проде: каталог, «тип + модель», товар на uk — названия типов прежние;
  экран «Імпорт товарів» открывается; план `apply:ru-content` — только 107 типов + FAQ.
- Админка: «Типи деталей» → «Локалізація: Русский» — ru-название; пустое ru сохраняется.
- Файл `part-types.json` — ru-названия на вкус владельца.
