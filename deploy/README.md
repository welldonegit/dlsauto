# DLSAuto — деплой и воспроизведение сервера с нуля

Пошаговый ранбук: от чистого VPS до работающих stage и prod.
Делай по порядку, не пропуская шаги.

Модель деплоя: образы `web` и `worker` собираются в GitHub Actions и пушатся
в GHCR (`ghcr.io/<owner>/<repo>-web` и `-worker`, теги `stage` / `latest` /
`<sha>`). Сервер **только тянет и запускает** — ничего не собирается на хосте.

Единая переменная домена — `DOMAIN`:

- stage: `stage.${DOMAIN}`
- prod: `${DOMAIN}`

---

## 1. VPS на Hostpro

1. Закажи VPS: Hostpro NVMe, **Ubuntu 22.04**.
2. Получи root-доступ и публичный IP.
3. Войди по SSH под root:
   ```sh
   ssh root@<server-ip>
   ```

## 2. DNS в Cloudflare

1. Добавь домен в Cloudflare, поменяй NS у регистратора на Cloudflare.
2. Создай **A-записи** (обе — Proxied, оранжевое облако):
   - `@` → `<server-ip>` (prod — `${DOMAIN}`)
   - `stage` → `<server-ip>` (stage — `stage.${DOMAIN}`)
3. SSL/TLS → режим **Full (strict)**.
   Traefik на сервере выпустит Let's Encrypt-сертификат, Cloudflare держит
   свой edge-сертификат. Это согласовано с метками Traefik в compose-файлах.

> Пока DNS проксируется через Cloudflare, Let's Encrypt-челлендж должен
> проходить по HTTP-01 через порт 80 (он открыт в ufw). Если возникнут
> проблемы с выпуском серта за оранжевым облаком — временно поставь записи
> в DNS-only (серое облако), дождись серта, верни Proxied.

## 3. Первичная настройка сервера

1. Скопируй скрипт на сервер (или склонируй репозиторий):
   ```sh
   scp deploy/server-setup.sh root@<server-ip>:/root/
   ```
2. Запусти от root, передав свой публичный ключ для `deploy` (скрипт поставит
   его ДО отключения паролей; без ключа харденинг пропускается, чтобы не
   закрыть вход):

   ```sh
   ssh root@<server-ip>
   DEPLOY_PUBKEY="$(cat ~/.ssh/your_key.pub)" bash /root/server-setup.sh
   # если ключ уже лежит в root authorized_keys (хостер), можно без переменной:
   # bash /root/server-setup.sh
   ```

   Скрипт идемпотентный: обновит систему, создаст пользователя `deploy`,
   поставит ему SSH-ключ, настроит SSH-харденинг (только при наличии ключа),
   ufw (22/80/443; про Docker-порты в обход ufw — `docs/DEPLOY.md §5`), fail2ban,
   автообновления безопасности, Docker + compose, каталоги медиа
   `/data/stage/media` и `/data/prod/media`, каталог seed `/data/seed`, каталог
   логов `/var/log/dlsauto` (владелец `deploy`), установит Dokploy.

3. **Проверь вход под `deploy` в НОВОЙ сессии, не закрывая текущую** (root-вход
   по ключу остаётся запасным каналом):
   ```sh
   ssh deploy@<server-ip>
   ```
   Только убедившись, что новый вход работает, закрывай текущее окно. Если
   харденинг был пропущен (скрипт сообщит «нет ключа») — поставь ключ и запусти
   скрипт повторно. Дальше команды выполняй под `deploy` (sudo для привилегий).

## 4. Dokploy: первый вход и реестр GHCR

1. Порт 3000 наружу закрыт правилом в `DOCKER-USER` (юнит `dlsauto-panel-port-guard` из
   `server-setup.sh`; ufw его **не** закрывает — Docker публикует в обход ufw, `docs/DEPLOY.md` §5).
   Проверка с Mac: `nc -zv -w 5 <server-ip> 3000` → timed out/refused. Панель — через SSH-туннель:
   ```sh
   ssh -L 3000:localhost:3000 deploy@<server-ip>
   # затем в браузере: http://localhost:3000
   ```
   Создай админ-аккаунт.
2. Привязать панель к домену (`panel.${DOMAIN}`, HTTPS) можно позже — Web Server
   → Domain; порт 3000 при этом оставляем закрытым.
3. **Registry → добавить GHCR**:
   - Registry URL: `ghcr.io`
   - Username: твой GitHub-логин (владелец образов)
   - Password: **GitHub PAT** со scope `read:packages`
     Это нужно, чтобы сервер мог тянуть приватные образы из GHCR.

## 5. Создание приложений (stage и prod)

Создаём приложения из compose-файлов в `deploy/dokploy/`. **Сначала только
stage** — его деплоим и проверяем; prod поднимаем позже, перед публичным
запуском (`SITE_ENV=production` открывает индексацию). См. `docs/DEPLOY.md §16`.

Для каждого (stage сейчас, prod позже):

1. New → **Compose** (Docker Compose).
2. Источник compose:
   - `deploy/dokploy/stage.compose.yml` — для stage;
   - `deploy/dokploy/prod.compose.yml` — для prod.
     (Подключи репозиторий как источник или вставь содержимое — как удобнее в
     твоём Dokploy. Файлы ссылаются на `./init/extensions.sql` — он лежит рядом
     в `deploy/dokploy/init/` и монтируется в postgres для создания расширений
     `pg_trgm` и `unaccent`.)
3. Убедись, что приложение подключено к сети `dokploy-network` (external) —
   через неё Traefik маршрутизирует хосты.

## 6. Переменные окружения

Задай env в Dokploy для **каждого** приложения (референс — `.env.example`
в корне репозитория). Образы указывает Dokploy через `WEB_IMAGE` и
`WORKER_IMAGE`.

Обязательные переменные:

| Переменная               | Назначение                                                       |
| ------------------------ | ---------------------------------------------------------------- |
| `DOMAIN`                 | Корневой домен (stage сам добавит префикс `stage.`)              |
| `WEB_IMAGE`              | Ref образа web в GHCR (напр. `ghcr.io/<owner>/<repo>-web:stage`) |
| `WORKER_IMAGE`           | Ref образа worker (напр. `ghcr.io/<owner>/<repo>-worker:stage`)  |
| `POSTGRES_USER`          | Пользователь БД                                                  |
| `POSTGRES_PASSWORD`      | Пароль БД (разный для stage/prod)                                |
| `POSTGRES_DB`            | Имя БД                                                           |
| `PAYLOAD_SECRET`         | `openssl rand -hex 32`, разный для stage/prod                    |
| `PAYLOAD_ADMIN_EMAIL`    | Первый админ Payload                                             |
| `PAYLOAD_ADMIN_PASSWORD` | Пароль первого админа                                            |
| `WORKER_PORT`            | `3001`                                                           |
| `NEXT_PUBLIC_BUILD_SHA`  | SHA сборки (обычно подставляет CI)                               |

Примечания:

- `DATABASE_URL` **не задаём вручную** — в compose он собран из `POSTGRES_*`
  и указывает на сервис `postgres` внутри сети compose.
- Для prod и stage — **разные** пароли, секреты и теги образов (`stage` vs
  `latest`). Базы и тома тоже раздельные (`dlsauto-stage-pgdata` /
  `dlsauto-prod-pgdata`).
- Backup-переменные (`RCLONE_REMOTE`, `R2_BUCKET`, `BACKUP_RETENTION_DAYS`,
  `MEDIA_DIR`, `PG_CONTAINER`, `POSTGRES_USER`, `POSTGRES_DB`, `TELEGRAM_*`)
  нужны только скрипту бэкапа на хосте (см. шаг 9), в приложениях Dokploy они не
  требуются.

## 7. Первый деплой

1. В Dokploy нажми **Deploy** для stage, дождись, пока поднимутся
   `postgres` (healthy) → одноразовый `migrate` → `web` → `worker`.
2. prod — позже (см. §5 и `docs/DEPLOY.md §16`), не на первом деплое.
3. При пустой БД Payload автоматически создаст первого админа из
   `PAYLOAD_ADMIN_EMAIL` / `PAYLOAD_ADMIN_PASSWORD`.

> **Dual-stack обязателен (иначе uk-страницы 500).** Образ web слушает
> `HOSTNAME=::` (dual-stack), не `0.0.0.0`: middleware-rewrite `/`→`/uk` в
> standalone идёт через self-proxy на `localhost` (→ `::1` раньше IPv4). На
> IPv4-only биндинге этот хоп падает ECONNRESET→30 с→**500 на uk-страницах**, при
> этом `/api/health` отвечает 200 (он не проходит через rewrite) — healthcheck
> зелёный, сайт сломан. Задано в `Dockerfile` (`ENV HOSTNAME=::`). На первом
> деплое проверить именно **uk-страницу** (`/`), не только `/api/health`.
> Подробности — ADR 0009 / `docs/stages/RENDER_SPIKE_REPORT.md`.

## 8. Проверка

1. Health веб-приложения должен вернуть `ok` и версию сборки:
   ```sh
   curl -s https://stage.<DOMAIN>/api/health
   curl -s https://<DOMAIN>/api/health
   ```
   Ожидается HTTP 200 и JSON со статусом ok и `NEXT_PUBLIC_BUILD_SHA`.
2. **Открой uk-страницу** (`https://stage.<DOMAIN>/` и `/ru`) — ожидается HTTP 200.
   Если `/api/health` 200, а `/` отдаёт 500 — это IPv4-only биндинг (см. врезку выше).
3. Открой сайт в браузере — должен работать HTTPS (серт от Let's Encrypt,
   Cloudflare Full strict).
4. Worker без публичного маршрута — его состояние смотри в Dokploy (контейнер
   healthy по внутреннему `/health` на `3001`).

## 9. Бэкапы (cron + R2)

Скрипт `deploy/backup.sh` делает `pg_dump` через `docker exec` в контейнере
postgres (версия pg_dump совпадает с сервером; хосту не нужны ни
`postgresql-client`, ни открытый порт БД — postgres живёт только во внутренней
сети compose), заливает дамп (в `db/`) и каталог медиа (в `media/`) в R2,
ротирует дампы старше `BACKUP_RETENTION_DAYS` и шлёт алерт в Telegram при ошибке.
На каждый набор (stage/prod) — свой env-файл и своя строка cron.

1. Установи `rclone` на хост, настрой remote для Cloudflare R2 с именем из
   `RCLONE_REMOTE` (например `r2`). Убедись, что `deploy` в группе docker
   (server-setup это делает):
   ```sh
   sudo apt-get install -y rclone
   rclone config   # создать remote типа S3 → Cloudflare R2
   ```
2. Положи env в `/etc/dlsauto/backup.prod.env` и `/etc/dlsauto/backup.stage.env`
   (chmod 600, owner deploy). Для каждого: `RCLONE_REMOTE`, `R2_BUCKET`,
   `BACKUP_RETENTION_DAYS`, `MEDIA_DIR` (`/data/prod/media` или `/data/stage/media`),
   `PG_CONTAINER` (имя контейнера postgres из `docker ps`), `POSTGRES_USER`,
   `POSTGRES_DB` (те же, что в env приложения), `TELEGRAM_BOT_TOKEN`,
   `TELEGRAM_CHAT_ID`. Шаблон — в комментарии в конце `deploy/backup.sh`.
3. Положи скрипт на хост и создай каталог логов (его создаёт и `server-setup.sh`):
   ```sh
   sudo mkdir -p /opt/dlsauto/deploy && sudo install -m 755 -o deploy -g deploy deploy/backup.sh /opt/dlsauto/deploy/backup.sh
   sudo mkdir -p /var/log/dlsauto && sudo chown deploy:deploy /var/log/dlsauto
   ```
4. Добавь строки в cron пользователя `deploy` (`crontab -e`) — разнеси по времени
   (логи в `/var/log/dlsauto/`, т.к. `/var/log` принадлежит root):
   ```
   30 3 * * * set -a; . /etc/dlsauto/backup.prod.env;  set +a; /opt/dlsauto/deploy/backup.sh >> /var/log/dlsauto/backup-prod.log  2>&1
   0  4 * * * set -a; . /etc/dlsauto/backup.stage.env; set +a; /opt/dlsauto/deploy/backup.sh >> /var/log/dlsauto/backup-stage.log 2>&1
   ```
5. Прогони первый бэкап вручную и проверь, что в R2 появились объекты:
   ```sh
   set -a; . /etc/dlsauto/backup.prod.env; set +a; /opt/dlsauto/deploy/backup.sh
   rclone ls ${RCLONE_REMOTE}:${R2_BUCKET}/db/
   rclone ls ${RCLONE_REMOTE}:${R2_BUCKET}/media/ | head
   ```
6. Восстановление (проверяй на stage, не на prod) — команды в конце
   `deploy/backup.sh`. В **непустую** базу нельзя лить дамп «поверх» (он без DROP →
   `already exists`): сперва `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`,
   затем `gunzip -c … | docker exec -i $PG_CONTAINER psql … --set ON_ERROR_STOP=1`;
   медиа `rclone copy …/media/ $MEDIA_DIR/` + `chown -R 1000:1000 $MEDIA_DIR`.

## 10. GitHub Secrets для workflow деплоя

Сборка и пуш образов идут в GitHub Actions. Нужны секреты репозитория:

- `DOKPLOY_PROD_WEBHOOK` — URL деплой-вебхука prod-приложения из Dokploy
  (необязательный: без него Deploy — кнопкой). Ветка `stage` и её вебхук с 18.12
  не используются — одна ветка `main`.
- Для пуша в GHCR отдельный секрет не нужен — используется встроенный
  `GITHUB_TOKEN` (дай workflow права `packages: write`).

После пуша в `main` CI (`ci.yml`) проверяет код и собирает образы `:<sha>`; только
если оба зелёные — ставит `:latest` на этот sha и дёргает вебхук Dokploy (если задан).

---

### Краткий чек-лист

- [ ] VPS Ubuntu 22.04, root-доступ
- [ ] DNS: A `@` и `stage` → IP, Proxied, SSL Full (strict)
- [ ] `server-setup.sh` отработал, SSH-ключ `deploy` установлен
- [ ] Dokploy открыт, GHCR-реестр подключён (PAT `read:packages`)
- [ ] Приложения stage и prod созданы из `deploy/dokploy/*.compose.yml`
- [ ] Env заданы (см. `.env.example`), разные для stage/prod
- [ ] Первый деплой прошёл, `/api/health` → ok + версия
- [ ] Cron на `backup.sh` настроен, тестовый прогон удачен
- [ ] GitHub Secret `DOKPLOY_PROD_WEBHOOK` задан (необязательно)
