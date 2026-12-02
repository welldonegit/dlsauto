#!/usr/bin/env bash
#
# DLSAuto — ежедневный бэкап (запускается из cron).
#
# Делает:
#   1) pg_dump базы в gzip с таймстампом во временный каталог
#      (через `docker exec` в контейнере postgres — версия pg_dump совпадает
#      с сервером, хосту не нужны ни postgresql-client, ни открытый порт БД:
#      postgres опубликован только во внутренней сети compose);
#   2) заливает дамп и каталог медиа в Cloudflare R2 через rclone;
#   3) ротация: удаляет из R2 бэкапы старше ${BACKUP_RETENTION_DAYS} дней;
#   4) при ЛЮБОЙ ошибке шлёт алерт в Telegram и завершается с ненулевым кодом.
#
# Конфигурация берётся из окружения (переменные из .env.example). Запускать с
# подгруженным env-файлом (см. crontab-блок внизу). На один набор (stage ИЛИ
# prod) — свой env-файл и своя строка cron: у них разные PG_CONTAINER, БД,
# MEDIA_DIR и префикс в R2.
#
set -euo pipefail

# ---------------------------------------------------------------------------
# config (из env)
# ---------------------------------------------------------------------------
RCLONE_REMOTE="${RCLONE_REMOTE:-}"
R2_BUCKET="${R2_BUCKET:-}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
# Каталог медиа конкретного набора: /data/stage/media или /data/prod/media.
MEDIA_DIR="${MEDIA_DIR:-/data/prod/media}"
TELEGRAM_BOT_TOKEN="${TELEGRAM_BOT_TOKEN:-}"
TELEGRAM_CHAT_ID="${TELEGRAM_CHAT_ID:-}"
# Имя РАБОТАЮЩЕГО контейнера postgres набора (docker ps). pg_dump запускается
# внутри него, поэтому доступ к БД не зависит от хоста.
PG_CONTAINER="${PG_CONTAINER:-}"
POSTGRES_USER="${POSTGRES_USER:-}"
POSTGRES_DB="${POSTGRES_DB:-}"

TMP_DIR=""

log() {
  printf '[backup %s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

# ---------------------------------------------------------------------------
# алерт в Telegram + очистка (срабатывает на любой ошибке через trap)
# ---------------------------------------------------------------------------
notify_failure() {
  local exit_code=$?
  local line_no="${1:-?}"
  local msg="DLSAuto backup FAILED (exit ${exit_code}, line ${line_no}) on $(hostname) at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  log "${msg}"

  if [ -n "${TELEGRAM_BOT_TOKEN}" ] && [ -n "${TELEGRAM_CHAT_ID}" ]; then
    curl -fsS --max-time 20 \
      -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
      --data-urlencode "chat_id=${TELEGRAM_CHAT_ID}" \
      --data-urlencode "text=${msg}" >/dev/null 2>&1 || \
      log "Не удалось отправить алерт в Telegram"
  else
    log "TELEGRAM_BOT_TOKEN/CHAT_ID не заданы — алерт не отправлен"
  fi

  cleanup
  exit "${exit_code}"
}

cleanup() {
  if [ -n "${TMP_DIR}" ] && [ -d "${TMP_DIR}" ]; then
    rm -rf "${TMP_DIR}"
  fi
}

# ERR отлавливает любую упавшую команду (set -e); передаём номер строки
trap 'notify_failure "${LINENO}"' ERR

# ---------------------------------------------------------------------------
# валидация обязательных переменных
# ---------------------------------------------------------------------------
require_vars() {
  local missing=""
  local v
  for v in RCLONE_REMOTE R2_BUCKET MEDIA_DIR PG_CONTAINER POSTGRES_USER POSTGRES_DB; do
    if [ -z "${!v}" ]; then
      missing="${missing} ${v}"
    fi
  done
  if [ -n "${missing}" ]; then
    log "Не заданы обязательные переменные:${missing}"
    exit 1
  fi
  if ! command -v rclone >/dev/null 2>&1; then
    log "rclone не установлен"
    exit 1
  fi
  if ! command -v docker >/dev/null 2>&1; then
    log "docker не установлен"
    exit 1
  fi
  if ! docker ps --format '{{.Names}}' | grep -qx "${PG_CONTAINER}"; then
    log "Контейнер postgres '${PG_CONTAINER}' не запущен (проверьте docker ps)"
    exit 1
  fi
}

# ---------------------------------------------------------------------------
# шаги
# ---------------------------------------------------------------------------
do_dump() {
  local ts dump_file
  ts="$(date -u +%Y%m%d-%H%M%S)"
  TMP_DIR="$(mktemp -d /tmp/dlsauto-backup.XXXXXX)"
  dump_file="${TMP_DIR}/dlsauto-${ts}.sql.gz"

  log "pg_dump (в контейнере ${PG_CONTAINER}) → ${dump_file}"
  # Без -t/-i: чистый stdout, иначе псевдо-tty портит бинарный поток в gzip.
  docker exec "${PG_CONTAINER}" \
    pg_dump --no-owner --no-privileges -U "${POSTGRES_USER}" "${POSTGRES_DB}" \
    | gzip -9 > "${dump_file}"

  # вернуть путь через глобал
  DUMP_FILE="${dump_file}"
}

do_upload() {
  log "Заливаю дамп в ${RCLONE_REMOTE}:${R2_BUCKET}/db/"
  rclone copy "${DUMP_FILE}" "${RCLONE_REMOTE}:${R2_BUCKET}/db/" \
    --s3-no-check-bucket

  if [ -d "${MEDIA_DIR}" ]; then
    log "Синхронизирую медиа ${MEDIA_DIR} → ${RCLONE_REMOTE}:${R2_BUCKET}/media/"
    rclone sync "${MEDIA_DIR}" "${RCLONE_REMOTE}:${R2_BUCKET}/media/" \
      --s3-no-check-bucket
  else
    log "Каталог медиа ${MEDIA_DIR} не найден — пропуск медиа"
  fi
}

do_rotate() {
  log "Ротация: удаляю дампы старше ${BACKUP_RETENTION_DAYS} дней"
  # Ротируем только дампы в db/. Медиа — зеркало (sync), не версионируется.
  rclone delete "${RCLONE_REMOTE}:${R2_BUCKET}/db/" \
    --min-age "${BACKUP_RETENTION_DAYS}d"
}

# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------
main() {
  require_vars
  do_dump
  do_upload
  do_rotate
  cleanup
  log "Бэкап успешно завершён"
}

main "$@"

# ===========================================================================
# CRON: запуск ежедневно (prod 03:30, stage 04:00 — чтобы не наложиться).
#
# backup.sh опирается на переменные окружения, поэтому env-файл нужно
# подгрузить перед запуском. На КАЖДЫЙ набор — свой env-файл. Пример для prod,
# /etc/dlsauto/backup.prod.env (chmod 600, owner deploy):
#
#   RCLONE_REMOTE=r2
#   R2_BUCKET=dlsauto-backups-prod
#   BACKUP_RETENTION_DAYS=30
#   MEDIA_DIR=/data/prod/media
#   PG_CONTAINER=<имя контейнера postgres prod из `docker ps`>
#   POSTGRES_USER=<тот же, что в env приложения prod>
#   POSTGRES_DB=<та же БД, что в env приложения prod>
#   TELEGRAM_BOT_TOKEN=...
#   TELEGRAM_CHAT_ID=...
#
# Логи — в /var/log/dlsauto/ (deploy им владеет; /var/log принадлежит root и
# напрямую deploy туда писать не может). Каталог создаёт server-setup.sh.
# Строки в crontab пользователя deploy (`crontab -e`):
#
#   30 3 * * * set -a; . /etc/dlsauto/backup.prod.env;  set +a; /opt/dlsauto/deploy/backup.sh >> /var/log/dlsauto/backup-prod.log  2>&1
#   0  4 * * * set -a; . /etc/dlsauto/backup.stage.env; set +a; /opt/dlsauto/deploy/backup.sh >> /var/log/dlsauto/backup-stage.log 2>&1
#
# `set -a` экспортирует переменные из env-файла в окружение скрипта. Скрипт
# кладётся в /opt/dlsauto/deploy/backup.sh (см. docs/DEPLOY.md §15, шаг 1). deploy
# должен быть в группе docker (server-setup это делает).
#
# ВОССТАНОВЛЕНИЕ (проверяйте на stage, не на prod). Дамп — плоский SQL без DROP,
# поэтому в НЕПУСТУЮ базу его нельзя лить «поверх» (ERROR: … already exists, данные
# не вернутся): сперва очищаем схему, затем грузим с ON_ERROR_STOP=1.
#   # БД:
#   rclone copy ${RCLONE_REMOTE}:${R2_BUCKET}/db/<файл>.sql.gz /tmp/
#   docker exec -i ${PG_CONTAINER} psql -U ${POSTGRES_USER} -d ${POSTGRES_DB} \
#     -v ON_ERROR_STOP=1 -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
#   gunzip -c /tmp/<файл>.sql.gz | docker exec -i ${PG_CONTAINER} \
#     psql -U ${POSTGRES_USER} -d ${POSTGRES_DB} --set ON_ERROR_STOP=1
#   # Медиа:
#   rclone copy ${RCLONE_REMOTE}:${R2_BUCKET}/media/ ${MEDIA_DIR}/
#   chown -R 1000:1000 ${MEDIA_DIR}   # вернуть владельца (node/deploy) после восстановления
#   # после — перезапустите web (сброс кэша данных).
# ===========================================================================
