#!/usr/bin/env bash
#
# DLSAuto — первичная настройка чистого сервера Ubuntu 22.04.
#
# Запускать ОДИН раз на свежем VPS (Hostpro NVMe) от root:
#   bash server-setup.sh
#
# Скрипт идемпотентный: каждый шаг проверяет «уже сделано» перед действием,
# повторный запуск безопасен.
#
# БЕЗОПАСНОСТЬ SSH (важно):
#   Скрипт САМ ставит SSH-ключ пользователю `deploy` ПЕРЕД отключением
#   парольного входа и отключает пароли ТОЛЬКО если ключ реально появился —
#   иначе харденинг пропускается, чтобы не закрыть вам вход. Источник ключа:
#     1) переменная DEPLOY_PUBKEY (путь к .pub или сам ключ), либо
#     2) /root/.ssh/authorized_keys (хостер обычно кладёт ваш ключ сюда).
#   Примеры:
#     DEPLOY_PUBKEY=~/.ssh/id_ed25519.pub bash server-setup.sh
#     bash server-setup.sh            # возьмёт ключ из root authorized_keys
#   Вход под root остаётся по ключу (PermitRootLogin prohibit-password) как
#   запасной канал; штатно дальше работаем под `deploy` через sudo.
#
set -euo pipefail

DEPLOY_USER="deploy"
# Медиа каждого набора лежит в своём каталоге на хосте (bind-mount в compose):
# stage → /data/stage/media, prod → /data/prod/media. Оба владеет deploy
# (uid 1000 == node внутри контейнера), поэтому и контейнер пишет, и бэкап читает.
MEDIA_BASE="/data"
MEDIA_DIRS=("/data/stage/media" "/data/prod/media")
# Staging-каталог для разовой доставки seed-ассетов/выгрузок (docs/DEPLOY.md §9.0
# rsync'ит сюда с локальной машины). Создаём заранее владельцем deploy.
SEED_DIR="/data/seed"
# Каталог логов бэкапа: /var/log принадлежит root, deploy туда писать не может,
# поэтому свой каталог под deploy (docs/DEPLOY.md §15).
LOG_DIR="/var/log/dlsauto"
# Публичный ключ для deploy: путь к .pub или сам ключ. Если пусто — берём root.
DEPLOY_PUBKEY="${DEPLOY_PUBKEY:-}"
SSHD_HARDENING_FILE="/etc/ssh/sshd_config.d/99-hardening.conf"
# Выставляется в step_ssh_hardening, читается в print_summary.
HARDENING_APPLIED=0

# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
log() {
  printf '\n\033[1;34m==> %s\033[0m\n' "$*"
}

warn() {
  printf '\033[1;33m[warn] %s\033[0m\n' "$*" >&2
}

require_root() {
  if [ "$(id -u)" -ne 0 ]; then
    printf '\033[1;31m[error] Этот скрипт нужно запускать от root (sudo).\033[0m\n' >&2
    exit 1
  fi
}

# ---------------------------------------------------------------------------
# steps
# ---------------------------------------------------------------------------
step_apt_update() {
  log "apt update + upgrade (non-interactive)"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get upgrade -y
  # базовые утилиты, которые понадобятся дальше
  apt-get install -y ca-certificates curl gnupg lsb-release ufw
}

step_create_deploy_user() {
  log "Создание пользователя '${DEPLOY_USER}' с sudo"
  if id "${DEPLOY_USER}" >/dev/null 2>&1; then
    log "Пользователь '${DEPLOY_USER}' уже существует — пропуск создания"
  else
    adduser --disabled-password --gecos "" "${DEPLOY_USER}"
  fi

  # добавить в группу sudo (идемпотентно)
  if id -nG "${DEPLOY_USER}" | tr ' ' '\n' | grep -qx "sudo"; then
    log "Пользователь уже в группе sudo"
  else
    usermod -aG sudo "${DEPLOY_USER}"
    log "Пользователь добавлен в группу sudo"
  fi

  # каталог ~/.ssh с правильными правами
  local ssh_dir="/home/${DEPLOY_USER}/.ssh"
  mkdir -p "${ssh_dir}"
  touch "${ssh_dir}/authorized_keys"
  chmod 700 "${ssh_dir}"
  chmod 600 "${ssh_dir}/authorized_keys"
  chown -R "${DEPLOY_USER}:${DEPLOY_USER}" "${ssh_dir}"
}

step_install_deploy_key() {
  log "Установка SSH-ключа пользователю '${DEPLOY_USER}' (до отключения паролей)"
  local auth="/home/${DEPLOY_USER}/.ssh/authorized_keys"

  # Источник 1 — DEPLOY_PUBKEY (путь к файлу .pub или сам ключ строкой).
  if [ -n "${DEPLOY_PUBKEY}" ]; then
    if [ -f "${DEPLOY_PUBKEY}" ]; then
      log "Беру ключ из файла ${DEPLOY_PUBKEY}"
      cat "${DEPLOY_PUBKEY}" >> "${auth}"
    else
      log "Беру ключ из переменной DEPLOY_PUBKEY (значение-строка)"
      printf '%s\n' "${DEPLOY_PUBKEY}" >> "${auth}"
    fi
  # Источник 2 — authorized_keys пользователя root (ключ от хостера).
  elif [ -s /root/.ssh/authorized_keys ]; then
    log "DEPLOY_PUBKEY не задан — копирую authorized_keys от root"
    cat /root/.ssh/authorized_keys >> "${auth}"
  fi

  # Убираем дубликаты и пустые строки, фиксируем права.
  if [ -s "${auth}" ]; then
    grep -v '^[[:space:]]*$' "${auth}" | sort -u > "${auth}.tmp" && mv "${auth}.tmp" "${auth}"
  fi
  chmod 600 "${auth}"
  chown "${DEPLOY_USER}:${DEPLOY_USER}" "${auth}"

  if [ -s "${auth}" ]; then
    log "У '${DEPLOY_USER}' установлено ключей: $(wc -l < "${auth}")"
  else
    warn "У '${DEPLOY_USER}' НЕТ SSH-ключа. Передайте ключ так:"
    warn "  DEPLOY_PUBKEY=~/.ssh/ваш_ключ.pub bash server-setup.sh"
    warn "или добавьте свой публичный ключ в ${auth}. Парольный вход НЕ будет"
    warn "отключён, пока ключа нет (иначе вы потеряете доступ к серверу)."
  fi
}

step_ssh_hardening() {
  local auth="/home/${DEPLOY_USER}/.ssh/authorized_keys"
  # Защита от самоблокировки: не отключаем пароли, пока у deploy нет ключа.
  if [ ! -s "${auth}" ]; then
    warn "Пропуск SSH-харденинга: у '${DEPLOY_USER}' нет ключа в ${auth}."
    warn "Поставьте ключ (см. выше) и запустите скрипт повторно — он идемпотентен."
    HARDENING_APPLIED=0
    return 0
  fi

  log "Настройка SSH-харденинга (${SSHD_HARDENING_FILE})"
  HARDENING_APPLIED=1
  mkdir -p "$(dirname "${SSHD_HARDENING_FILE}")"

  local desired
  desired=$(cat <<'EOF'
# DLSAuto SSH hardening — managed by deploy/server-setup.sh
PasswordAuthentication no
PermitRootLogin prohibit-password
EOF
)

  if [ -f "${SSHD_HARDENING_FILE}" ] && [ "$(cat "${SSHD_HARDENING_FILE}")" = "${desired}" ]; then
    log "SSH-харденинг уже применён — пропуск"
    HARDENING_APPLIED=1
    return 0
  fi

  printf '%s\n' "${desired}" > "${SSHD_HARDENING_FILE}"
  chmod 644 "${SSHD_HARDENING_FILE}"

  # Проверяем конфиг и перезагружаем sshd
  if sshd -t; then
    systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
    log "sshd перезагружен с новым конфигом"
  else
    warn "sshd -t сообщил об ошибке конфигурации; sshd НЕ перезагружен"
  fi
}

step_ufw() {
  log "Настройка UFW (deny incoming, allow 22/80/443)"
  ufw allow 22/tcp
  ufw allow 80/tcp
  ufw allow 443/tcp
  ufw default deny incoming
  ufw default allow outgoing
  # --force, чтобы не было интерактивного запроса; enable идемпотентен
  ufw --force enable
  ufw status verbose || true
}

step_fail2ban() {
  log "Установка и запуск fail2ban"
  if ! dpkg -s fail2ban >/dev/null 2>&1; then
    apt-get install -y fail2ban
  else
    log "fail2ban уже установлен"
  fi
  systemctl enable fail2ban
  systemctl start fail2ban
}

step_unattended_upgrades() {
  log "Настройка автоматических обновлений безопасности (unattended-upgrades)"
  if ! dpkg -s unattended-upgrades >/dev/null 2>&1; then
    apt-get install -y unattended-upgrades
  else
    log "unattended-upgrades уже установлен"
  fi

  # Включаем периодические обновления идемпотентно
  cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

  systemctl enable unattended-upgrades
  systemctl start unattended-upgrades
}

step_docker() {
  log "Установка Docker Engine + compose plugin"
  if command -v docker >/dev/null 2>&1; then
    log "Docker уже установлен ($(docker --version)) — пропуск установки"
  else
    curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
    sh /tmp/get-docker.sh
    rm -f /tmp/get-docker.sh
    systemctl enable docker
    systemctl start docker
  fi

  # deploy в группу docker (идемпотентно)
  if id -nG "${DEPLOY_USER}" | tr ' ' '\n' | grep -qx "docker"; then
    log "Пользователь '${DEPLOY_USER}' уже в группе docker"
  else
    usermod -aG docker "${DEPLOY_USER}"
    log "Пользователь '${DEPLOY_USER}' добавлен в группу docker (нужен релогин)"
  fi
}

step_media_dir() {
  log "Создание каталогов медиа: ${MEDIA_DIRS[*]}"
  # Каталоги должны существовать и принадлежать deploy (uid 1000) ДО первого
  # деплоя: compose монтирует их bind-mount'ом в контейнер (node, uid 1000).
  # Если каталог создаст сам Docker при первом mount, он будет root:root и
  # контейнер не сможет писать.
  local d
  for d in "${MEDIA_DIRS[@]}"; do
    mkdir -p "${d}"
    chown -R "${DEPLOY_USER}:${DEPLOY_USER}" "${d}"
    chmod 755 "${d}"
  done
  chown "${DEPLOY_USER}:${DEPLOY_USER}" "${MEDIA_BASE}" 2>/dev/null || true

  # /data/seed — приёмник для rsync seed-ассетов/выгрузок при наполнении (§9.0).
  mkdir -p "${SEED_DIR}"
  chown "${DEPLOY_USER}:${DEPLOY_USER}" "${SEED_DIR}"
  chmod 755 "${SEED_DIR}"
}

step_log_dir() {
  log "Создание каталога логов бэкапа ${LOG_DIR} (владелец ${DEPLOY_USER})"
  # cron бэкапа пишет сюда из-под deploy; /var/log напрямую deploy недоступен.
  mkdir -p "${LOG_DIR}"
  chown "${DEPLOY_USER}:${DEPLOY_USER}" "${LOG_DIR}"
  chmod 755 "${LOG_DIR}"
}

step_dokploy() {
  log "Установка Dokploy"
  # Проверяем по контейнеру/сервису dokploy
  if docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qi "dokploy"; then
    log "Dokploy уже установлен (найден контейнер dokploy) — пропуск"
    return 0
  fi
  if systemctl list-units --all 2>/dev/null | grep -qi "dokploy"; then
    log "Dokploy уже установлен (найден systemd-сервис) — пропуск"
    return 0
  fi

  curl -sSL https://dokploy.com/install.sh | sh
}

print_summary() {
  local hardening_line
  if [ "${HARDENING_APPLIED}" -eq 1 ]; then
    hardening_line="Парольный вход по SSH ОТКЛЮЧЁН (ключ deploy установлен)."
  else
    hardening_line="Парольный вход по SSH пока ВКЛЮЧЁН — ключа deploy не было; поставьте ключ и запустите скрипт ещё раз."
  fi

  cat <<EOF

\033[1;32m====================================================================\033[0m
\033[1;32m DLSAuto — первичная настройка сервера завершена.\033[0m
\033[1;32m====================================================================\033[0m

  SSH: ${hardening_line}
  Вход под root остаётся по ключу (prohibit-password) как запасной канал.
  Штатно дальше работаем под '${DEPLOY_USER}' (sudo для привилегий).

Что сделать дальше:

  1. ПРОВЕРИТЬ вход под '${DEPLOY_USER}' в НОВОЙ сессии, НЕ закрывая текущую:
       ssh ${DEPLOY_USER}@<server-ip>
     Только убедившись, что новый вход работает, закрывайте текущее окно.

  2. Открыть Dokploy UI. Порт 3000 наружу не открыт (ufw) — заходите через
     SSH-туннель с вашей машины:
       ssh -L 3000:localhost:3000 ${DEPLOY_USER}@<server-ip>
     затем в браузере: http://localhost:3000  (создать админ-аккаунт Dokploy).

  3. Дальше — по инструкции docs/DEPLOY.md / deploy/README.md:
     подключить реестр GHCR, создать приложения stage/prod из
     deploy/dokploy/*.compose.yml, задать env, задеплоить.

  Примечание: членство '${DEPLOY_USER}' в группе docker применится после
  повторного входа (релогина).

EOF
}

# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------
main() {
  require_root
  step_apt_update
  step_create_deploy_user
  step_install_deploy_key
  step_ssh_hardening
  step_ufw
  step_fail2ban
  step_unattended_upgrades
  step_docker
  step_media_dir
  step_log_dir
  step_dokploy
  print_summary
}

main "$@"
