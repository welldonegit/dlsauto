# Партия 26, сессия 26.0 — отчёт

**Сделано:** разбор шага 0 по 18 пунктам — `STAGE_IMPORT_ADMIN_26_ARCH.md` (схема, разбивка
26.1–26.5, 15 вопросов владельцу); базовая точка регрессии снята. Код приложения не менялся.

**Изменённые файлы:** `docs/stages/STAGE_IMPORT_ADMIN_26_PROMPT.md` (промпт),
`docs/stages/STAGE_IMPORT_ADMIN_26_ARCH.md`, этот отчёт, `scripts/regression-snapshot.ts`,
`scripts/next-script-shim.ts`, `package.json` (скрипт `regression:snapshot`), `.gitignore`
(`.regression/`).

**Поля, коллекции:** нет (схема — только предложение, ARCH §17, вопрос В13).
**Функции:** `pnpm regression:snapshot` (снимок / `--compare`); `next-script-shim` — проходной
кэш `unstable_cache` и `AsyncLocalStorage` для скриптов, читающих слой данных вне Next.
**Переиспользовано:** `getPromFeed`, `getGoogleFeed`, `buildKeycrmCatalog`, `buildKeycrmStocks`,
`replacePromCodes`, `availability()`, `readWorkbook` — снимок зовёт те же функции, что маршруты.

**Проверки:** снимок на копии `dlsauto_base26` (Prom 0, Google 1061, каталог KeyCRM 1405 и
первые 5, остатки 1405, коды Prom 1407, `availability()` 1405); повторный снимок — 0 различий;
сравнение ловит подменённый товар в фиде Google. eslint, prettier, tsc по скриптам — чисто.
`pnpm quality` не гонялся (кода приложения нет).

**Не проверено:** состояние stage (товары без `promId`, связанные — вопрос В9); статус
последних прогонов Actions — `gh` в контейнере нет.

**Главное для следующих сессий:**
- готового разбора v4/v5, валидатора Р43 и типа/стороны по названию **нет** (ARCH §1, В1);
- скрытие до KeyCRM — поле `lifecycle`, не `status` (ARCH §2);
- 12 расхождений воркера Р84 с правилами (ARCH §11.3), разнесены по 26.3 и 26.5;
- снимок «после» — на копии `dlsauto_base26` с тем же `.env` (ARCH §18).

**Коммиты:** `0569a5d` (промпт; базовая точка), `f055be7`, `f5eeb34` (скрипт снимка), коммит
ARCH и отчёта — следующий.

**Статус:** ждёт ответов владельца на вопросы ARCH §20; после них — решения в ARCH, коммит,
сессия закрыта.
