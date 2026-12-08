# Handoff: DLSAuto — Вакансії + сторінка вакансії

## Огляд
Дві сторінки розділу кар'єри DLSAuto (авторозбірка, Запоріжжя):
1. **Вакансії** (`DLSAuto-Вакансії.dc.html`) — загальна сторінка: перший екран, «Чому з нами працюють», список відкритих вакансій.
2. **Вакансія** (`DLSAuto-Вакансія.dc.html`) — окрема сторінка вакансії з власним URL `?v=<slug>`: хлібні крихти, заголовок + інфопанель, опис (3 блоки), форма відгуку.

## Про файли
Файли — **дизайн-референси в HTML**, не продакшн-код. Завдання — відтворити їх у стеку проєкту (React/Vue/Next тощо) за його патернами. Якщо стеку ще немає — обрати доречний фреймворк.
Файли відкриваються в браузері напряму (поруч мають лежати `support.js` і залежності з цієї папки). Стилі інлайнові; адаптивні значення обчислюються в `renderVals()` у класі `Component` внизу кожного файлу.

## Fidelity
**High-fidelity.** Кольори, типографіка, відступи, стани — фінальні. Відтворювати піксель-у-піксель.

## Спільне
- Хедер і футер — ті самі, що на головній, 1:1: `DLSHeaderHero` (з `hero=false`) + `DLSFooter` + `DLSCart` (кошик-drawer). Спрощених версій немає.
- Шрифт: **Golos Text** 400/500/600 (Google Fonts).
- `body`: margin 0, фон `#FCFCFD`, `-webkit-font-smoothing: antialiased`.

### Брейкпоінти (за `window.innerWidth`)
| device | ширина | бічний відступ (side) | вертикальний блок (block) |
|---|---|---|---|
| desktop | ≥1360 | 64px | 100px |
| laptop | 1024–1359 | 32px | 100px |
| tablet | 768–1023 | 32px | 75px |
| mobile | <768 | 16px | 75px |

`wide` = desktop або laptop. Контейнер: `max-width: calc(1312px + side*2)`, `margin: 0 auto`, `padding-inline: side`.

### Кнопка Primary (червона)
height 56px, radius 8px, фон `#E0001B`, текст `#FCFCFD` 16/600. Hover: radial-gradient `#B80016` розростається з центру — `background-image: radial-gradient(circle, #B80016 0 49%, transparent 50%)`, `background-size` 0% → 300%, `transition: background-size 480ms cubic-bezier(0.22,1,0.36,1)`. Focus: `outline: 2px solid #1E232B; outline-offset: 2px`.

### Кнопка Outline («Детальніше»)
height 48px, radius 8px, border 1px `#E0001B`, текст `#E0001B` 16/600, фон transparent → hover `rgba(224,0,27,0.08)`, 150ms ease-out.

### Тег-чип (формат роботи)
height 32px, padding 0 12px, radius 8px, border 1px `#E6E9EE`, фон `#FCFCFD`, текст 14/500 `#1E232B`, gap 8px; ліворуч крапка 6×6 `#1F8A4C` (зелена).

### Іконка-ромб (переваги)
Контейнер 48×48, margin-bottom 20px. Квадрат 30×30, radius 9px, rotate(45deg), фон `#E0001B`, позиція left/top 9px. Під ним — контурний дубль: border 1.5px `rgba(224,0,27,0.35)`, зсув translate(9px,9px) rotate(45deg). На темній картці контур `rgba(255,90,106,0.5)`.

---

## Сторінка 1: Вакансії

### 1. Перший екран
- Секція: padding `24px side block`.
- Grid: wide → `2fr 1fr`, інакше 1 колонка; gap 24px.
- **Фото-картка**: height `max(360px, 50vh)` (mobile 360px), radius 16px, фон `#1E232B`, overflow hidden. Фото `assets/contacts-gate.jpg` (cover). Оверлей: `linear-gradient(180deg, rgba(18,22,28,.55) 0%, rgba(18,22,28,0) 28%, rgba(18,22,28,0) 50%, rgba(18,22,28,.8) 100%)`.
  - Хлібні крихти зверху-зліва (inset 32px / mobile 16px): 14/20, `rgba(252,252,253,.8)`, поточна — `#FCFCFD`, роздільник «/», gap 8px. «Головна / Вакансії».
  - H1 «Робота в DLSAuto» внизу-зліва (той самий inset): 56/48/40/32px (desktop/laptop/tablet/mobile), line-height 1.05, 600, letter-spacing −0.03em, `#FCFCFD`, text-wrap balance.
- **Плашка**: фон `#FFFFFF`, border 1px `#E6E9EE`, radius 16px, padding 32px (mobile 24px 16px), flex column, space-between, gap 32px.
  - Текст: «Шукаємо людей, які знаються на авто або хочуть цьому навчитися. Працюємо в Запоріжжі, розбираємо пікапи та позашляховики, маємо власне СТО.» — 18px desktop / 16px laptop-tablet / 14px mobile, lh 1.5.
  - Primary «Переглянути відкриті вакансії», width 100% → плавний скрол до списку (з урахуванням prefers-reduced-motion).

### 2. Чому з нами працюють
- Фон секції `#F6F6F6`, padding `block side`.
- H2: 40px wide / 28px tablet / 24px mobile, lh 1.15, 600, ls −0.02em; margin-bottom 48px (mobile 32px).
- Grid: wide 3 колонки, tablet 2, mobile 1; gap 24px (mobile 16px).
- Комірка 1 — фото `assets/about-ceh.jpg`, radius 16px, min-height 200px (не-wide 240px).
- 5 карток: фон `#FFF`, border `#E6E9EE`, radius 16px, padding 32px (mobile 24px 16px), min-height 200px (не-wide auto), flex column gap 12px. Ромб → H3 (20px, mobile 18px, lh 1.25, 600, ls −0.01em) → текст 16/1.5 `#4A5260`.
  1. Стабільна оплата — Зарплата вчасно, без затримок.
  2. Навчаємо — Покажемо, як працювати з нашими авто та запчастинами.
  3. Свій напрям — Пікапи та позашляховики: вузька спеціалізація, зрозумілі задачі.
  4. Усе на одному майданчику — Розбірка, склад і СТО поруч.
  5. Команда — Невеликий колектив, де всі одне одного знають. **Темна**: фон/border `#12161C`, H3 `#FCFCFD`, текст `#A9B0BB`.

### 3. Відкриті вакансії
- Padding `block side`, scroll-margin-top 24px. H2 як вище.
- Grid карток: wide 3, tablet 2, mobile 1; gap 24/16px.
- **Картка вакансії** (`<article>`): фон `#FFF`, border `#E6E9EE`, radius 16px, padding 32px (mobile 24px 16px), flex column. Hover: `box-shadow: 0 12px 32px rgba(18,22,28,.16)`, 200ms.
  - Напрям-бейдж: h28, padding 0 10px, radius 8px, фон `#F3F5F7`, 13/500 `#4A5260`.
  - H3 назва: mt 16px, 24px (mobile 22px), lh 1.2, 600, ls −0.02em.
  - Чипи формату: mt 16px, gap 8px.
  - `<dl>` 2 колонки: mt 24px, mb 32px, pt 20px, border-top `#E6E9EE`, gap 16px. dt 14/20 `#6B7380`; dd mt 4px, 16/24, 600. «Досвід роботи», «Зарплата».
  - Outline «Детальніше» (margin-top auto) → посилання `DLSAuto-Вакансія.dc.html?v=<slug>`; aria-label «Детальніше: <назва>».
- **Порожній стан** (немає вакансій): картка, padding 48px (mobile 24px 16px), wide — row/center, інакше column/stretch, gap 24px. Текст «Зараз відкритих вакансій немає. Залиште контакти — ми зателефонуємо, коли з’являться.» (max-width 640px) + Primary-посилання «Залишити контакти» → Контакти.

---

## Сторінка 2: Вакансія (`?v=<slug>`)

Slug читається з `URLSearchParams.get('v')`. Невідомий/відсутній → `avtorozbirnyk`. `document.title` = «<назва> — Вакансії DLSAuto».

### 1. Перший екран
- Секція: padding `24px side 64px` (не-wide `… 48px`).
- **Хлібні крихти** над усім (не всередині картки): mb 24px, 14/20, посилання `#4A5260` → hover `#1E232B`, поточна `#1E232B`. «Головна / Вакансії / <назва>».
- Grid: wide `7fr 5fr`, інакше 1 колонка; gap 24px; stretch.
- **Картка заголовка**: фон `#12161C`, radius 16px, min-height 400px wide / 300px tablet / 240px mobile, padding 32px (mobile 24px 16px), flex column, justify flex-end. H1 назва: 64/56/44/36px, lh 1.05, 600, ls −0.03em, `#FCFCFD`, balance.
  - На mobile за дизайн-рішенням заголовок стоїть окремо без темного фону (див. обговорення); у файлі референсу — картка, перевірте фінальну поведінку з дизайнером.
- **Інфопанель**: фон `#FFF`, border `#E6E9EE`, radius 16px, padding як у картки, flex column.
  - Чипи формату (gap 8px).
  - `<dl>` mt 24px mb 32px: рядки flex space-between baseline, gap 16px, padding 14px 0, border-top `#E6E9EE` (останній + border-bottom). dt 14/20 `#6B7380`; dd 16/24 600, text-align right. «Напрям», «Досвід роботи», «Зарплата».
  - Primary «Відгукнутись на вакансію», width 100%, margin-top auto → скрол до форми.

### 2. Опис
- Padding `0 side block`.
- Для кожного з 3 блоків («Що потрібно робити», «Кого шукаємо», «Що пропонуємо»): grid wide `4fr 8fr` gap 48px, інакше 1 колонка gap 20px; padding 40px 0 (не-wide 32px 0). **Без роздільників між блоками.**
  - H2: 28px wide / 22px, lh 1.2, 600, ls −0.02em.
  - Список: gap 12px; пункт grid `6px 1fr` gap 14px baseline; маркер-крапка 6×6 `#E0001B` translateY(−2px); текст 18px desktop / 16px інші, lh 1.5, `#1E232B`, pretty.

### 3. Форма відгуку
- Фон секції `#F6F6F6`, padding `block side`, scroll-margin-top 24px.
- Grid: одна колонка `minmax(0, 640px)`, justify center, gap 48px (mobile 32px).
- H2 «Відгукнутись на вакансію» по центру: 40/28/24px, lh 1.15, 600, ls −0.02em.
- Картка форми: фон `#FFF`, border `#E6E9EE`, radius 16px, padding 32px / tablet 24px / mobile 16px. Форма flex column gap 16px, `novalidate`.
- **Поле з плаваючою міткою**: h56, radius 8px, фон `#F3F5F7`, border 1px transparent → focus `#1E232B` → error `#E0001B` (150ms). Мітка: left 16px, top 18px/16px → при фокусі чи значенні top 8px/12px, `#6B7380`, 150ms. Input: padding `22px 16px 6px`, 16/20 `#1E232B`.
  1. «Ім’я*» — required, autocomplete name. Помилка: «Вкажіть ім’я».
  2. «Телефон*» — type tel. Маска `+380 XX XXX XX XX` (лише цифри, 9 після коду; префікс 380/0 обрізається; при фокусі порожнього поля показується «+380 »). Помилка, якщо < 9 цифр: «Вкажіть номер повністю».
  3. «Розкажіть про себе» — textarea, rows 5, min-height 136px, resize vertical, padding `26px 16px 12px`, 16/22. Плейсхолдер при фокусі: «Досвід, з якими авто працювали, коли готові вийти» (`#A9B0BB`).
  - Текст помилки: mt 4px, 13/18 `#E0001B`. Помилка знімається при введенні.
- Primary «Надіслати» (submit, mt 8px, width 100%).
- Дисклеймер по центру 13/18 `#4A5260`: «Натискаючи, ви погоджуєтесь з [політикою конфіденційності]» — посилання `#1E232B`, underline `#A9B0BB` offset 3px → hover underline `#1E232B`.
- **Успіх** (замість форми, role=status): min-height 360px (mobile 280px), по центру, gap 24px. Іконка 56×56: коло stroke `#1F8A4C` 2px + галочка 2.5px. Текст «Дякуємо, ми зв’яжемося з вами» 20/1.4 600, max-width 360px.

## Стан
- Вакансії: `vacancies` (є/немає) — у продакшні з бекенду.
- Вакансія: `slug` з URL; `values {name, phone, about}`, `focus`, `errs {name, phone}`, `sent`.
- Сабміт: валідація → у продакшні POST на бекенд (ім'я, телефон у форматі +380…, текст, slug вакансії) → `sent = true`.
- Тюнінг `formState` / `device` / `vacancy` у файлах — лише для перегляду станів у прототипі.

## Дані вакансій
| slug | Назва | Напрям | Формат | Досвід | Зарплата |
|---|---|---|---|---|---|
| menedzher-z-prodazhu | Менеджер з продажу | Продажі | На місці · Повний день | від 1 року | за домовленістю |
| avtorozbirnyk | Авторозбірник | Розбірка | На місці · Повний день | бажано | за домовленістю |
| avtoslyusar | Автослюсар | СТО | На місці · Повний день | від 1 року | за домовленістю |

Тексти розділів — у константі `JOBS` у `DLSAuto-Вакансія.dc.html`. У «Менеджер з продажу» опису поки немає.

## Дизайн-токени
**Кольори**
- `#E0001B` — бренд червоний (primary, маркери, помилки)
- `#B80016` — червоний hover
- `#12161C` — темний бренд (картка заголовка, картка «Команда»)
- `#1E232B` — основний текст, focus
- `#4A5260` — вторинний текст
- `#6B7380` — мітки, dt
- `#A9B0BB` — плейсхолдер, текст на темному
- `#E6E9EE` — бордери
- `#F3F5F7` — фон полів, бейджів
- `#F6F6F6` — фон сірих секцій
- `#FCFCFD` — фон сторінки, текст на темному
- `#FFFFFF` — картки
- `#1F8A4C` — зелений (статус, успіх)

**Радіуси**: 16px картки · 8px кнопки/поля/чипи · 9px ромб.
**Тінь**: `0 12px 32px rgba(18,22,28,.16)` (hover картки вакансії).
**Відступи**: 4 · 8 · 12 · 14 · 16 · 20 · 24 · 32 · 48 · 64 · 75 · 100.
**Типографіка** (Golos Text): H1 64–32 / 1.05 / 600 / −0.03em · H2 40–24 / 1.15 / 600 / −0.02em · H2-опис 28–22 / 1.2 · H3 24–18 / 1.2–1.25 · body 18/16/14 / 1.5 · small 14/20 · caption 13/18.

## Асети
- `assets/contacts-gate.jpg` — фото першого екрана (замінити на фото команди).
- `assets/about-ceh.jpg` — фото в блоці переваг.
- Іконки — CSS-ромби та інлайн-SVG галочка, окремих файлів немає.

## Файли
- `DLSAuto-Вакансії.dc.html` — список вакансій
- `DLSAuto-Вакансія.dc.html` — сторінка вакансії
- `DLSHeaderHero.dc.html`, `DLSFooter.dc.html`, `DLSCart.dc.html` — спільні хедер/футер/кошик (як на головній)
- `support.js`, `image-slot.js`, `dls-*.js` — рантайм прототипу (для перегляду, не переносити)
- `assets/` — фото
