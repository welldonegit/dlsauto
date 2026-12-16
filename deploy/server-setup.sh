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
#   Ключ из DEPLOY_PUBKEY кладётся и в /root/.ssh/authorized_keys: вход под
#   root остаётся по ключу (PermitRootLogin prohibit-password) как запасной
#   канал. У `deploy` пароля нет — до закрытия root-сессии задайте его
#   (`passwd deploy`), иначе sudo под deploy не сработает (05.12: без пароля
#   deploy и без ключа root прав root на сервере не осталось).
#
# ПОРТ ПАНЕЛИ 3000:
#   Dokploy публикует 3000 через Docker, а Docker обходит ufw. Скрипт ставит
#   systemd-юнит, который после docker.service вставляет в цепочку DOCKER-USER
#   правило DROP для внешнего интерфейса по исходному порту 3000 (IPv4 и IPv6).
#
set -euo pipefail

DEPLOY_USER="deploy"
# Медиа прода лежит в каталоге на хосте (bind-mount в compose): /data/prod/media.
# После запуска на сервере только прод (решение владельца 10.12, stage удалён —
# docs/DEPLOY.md §22). Владелец deploy (uid 1000 == node внутри контейнера),
# поэтому и контейнер пишет, и бэкап читает.
MEDIA_BASE="/data"
MEDIA_DIRS=("/data/prod/media")
# Каталог для разовой доставки seed-ассетов/выгрузок (docs/DEPLOY.md §9.0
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
# Порт панели Dokploy и юнит, закрывающий его снаружи (docs/DEPLOY.md §5).
PANEL_PORT=3000
PANEL_GUARD_BIN="/usr/local/sbin/dlsauto-panel-port-guard"
PANEL_GUARD_UNIT="/etc/systemd/system/dlsauto-panel-port-guard.service"
# Выставляются в шагах, читаются в print_summary.
PANEL_GUARD_OK=0
ROOT_KEY_ADDED=0

# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
log() {
  printf '\n\033[1;34m==> %s\033[0m\n' "$*"
}

warn() {
  printf '\033[1;33m[warn] %s\033[0m\n' "$*" >&2
}

# Дописать ключи (stdin) в authorized_keys: без дублей и пустых строк, права 600.
append_keys() {
  local file="$1" owner="$2" dir
  dir="$(dirname "${file}")"
  mkdir -p "${dir}"
  chmod 700 "${dir}"
  touch "${file}"
  cat >> "${file}"
  { grep -v '^[[:space:]]*$' "${file}" || true; } | sort -u > "${file}.tmp"
  mv "${file}.tmp" "${file}"
  chmod 600 "${file}"
  chown "${owner}:${owner}" "${dir}" "${file}"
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
  if [[ " $(id -nG "${DEPLOY_USER}") " == *" sudo "* ]]; then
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
  # Тот же ключ кладём и root'у: при отключённых паролях без ключа у root
  # запасного входа под root нет (05.12).
  if [ -n "${DEPLOY_PUBKEY}" ]; then
    local key
    if [ -f "${DEPLOY_PUBKEY}" ]; then
      log "Беру ключ из файла ${DEPLOY_PUBKEY}"
      key="$(cat "${DEPLOY_PUBKEY}")"
    else
      log "Беру ключ из переменной DEPLOY_PUBKEY (значение-строка)"
      key="${DEPLOY_PUBKEY}"
    fi
    printf '%s\n' "${key}" | append_keys "${auth}" "${DEPLOY_USER}"
    printf '%s\n' "${key}" | append_keys /root/.ssh/authorized_keys root
    ROOT_KEY_ADDED=1
    log "Ключ добавлен и в /root/.ssh/authorized_keys (вход под root — по ключу)"
  # Источник 2 — authorized_keys пользователя root (ключ от хостера).
  elif [ -s /root/.ssh/authorized_keys ]; then
    log "DEPLOY_PUBKEY не задан — копирую authorized_keys от root"
    append_keys "${auth}" "${DEPLOY_USER}" < /root/.ssh/authorized_keys
  else
    append_keys "${auth}" "${DEPLOY_USER}" < /dev/null
  fi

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
  if [[ " $(id -nG "${DEPLOY_USER}") " == *" docker "* ]]; then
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
  if grep -qi "dokploy" <<< "$(docker ps -a --format '{{.Names}}' 2>/dev/null)"; then
    log "Dokploy уже установлен (найден контейнер dokploy) — пропуск"
    return 0
  fi
  if grep -qi "dokploy" <<< "$(systemctl list-units --all 2>/dev/null)"; then
    log "Dokploy уже установлен (найден systemd-сервис) — пропуск"
    return 0
  fi

  curl -sSL https://dokploy.com/install.sh | sh
}

# Docker публикует 3000 в обход ufw (его правила в nat/DOCKER срабатывают раньше
# ufw), так что «ufw пускает только 22/80/443» на порт панели не действует.
# Режем его в DOCKER-USER (Docker её не перезатирает) — только на внешнем
# интерфейсе и по ИСХОДНОМУ порту назначения (conntrack --ctorigdstport):
# внутренний трафик контейнеров на свой :3000 (web тоже слушает 3000) не
# задевается, SSH-туннель идёт через loopback. Правило ставит oneshot-юнит после
# docker.service — так оно переживает перезагрузку без iptables-persistent.
# Проверка -C перед -I: повтор не плодит дубли.
write_panel_port_guard() {
  {
    printf '#!/usr/bin/env bash\n'
    printf '# DLSAuto: закрыть порт панели Dokploy снаружи. Ставит deploy/server-setup.sh.\n'
    printf 'PORT=%s\n' "${PANEL_PORT}"
    cat <<'GUARD'
set -u
route_dev() {
  awk '{ for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit } }'
}
ext="$(ip -4 route show default 2>/dev/null | route_dev)"
ext6="$(ip -6 route show default 2>/dev/null | route_dev)"
if [ -z "${ext}" ]; then
  echo "dlsauto-panel-port-guard: нет маршрута по умолчанию, внешний интерфейс не найден" >&2
  exit 1
fi
guard() {
  local bin="$1" iface="$2" _
  # DOCKER-USER создаёт dockerd при старте; ждём до 30 с.
  for _ in $(seq 1 30); do
    "${bin}" -n -L DOCKER-USER >/dev/null 2>&1 && break
    sleep 1
  done
  if ! "${bin}" -n -L DOCKER-USER >/dev/null 2>&1; then
    echo "dlsauto-panel-port-guard: ${bin}: цепочки DOCKER-USER нет" >&2
    return 1
  fi
  local rule=(-i "${iface}" -p tcp -m conntrack --ctorigdstport "${PORT}" --ctdir ORIGINAL -j DROP)
  if "${bin}" -C DOCKER-USER "${rule[@]}" 2>/dev/null; then
    echo "${bin}: правило уже есть (${iface}, порт ${PORT})"
  else
    "${bin}" -I DOCKER-USER "${rule[@]}" && echo "${bin}: правило добавлено (${iface}, порт ${PORT})"
  fi
}
rc=0
guard iptables "${ext}" || rc=1
# IPv6: свой маршрут по умолчанию, если есть, иначе тот же интерфейс. Без
# ip6tables-цепочки DOCKER-USER (IPv6 в Docker выключен) Docker порт по IPv6 не
# публикует, это не ошибка.
if command -v ip6tables >/dev/null 2>&1; then
  if [ -n "${ext6}" ] || ip6tables -n -L DOCKER-USER >/dev/null 2>&1; then
    guard ip6tables "${ext6:-${ext}}" || echo "dlsauto-panel-port-guard: IPv6 пропущен" >&2
  fi
fi
exit "${rc}"
GUARD
  } > "${PANEL_GUARD_BIN}"
  chmod 755 "${PANEL_GUARD_BIN}"
}

write_panel_port_unit() {
  cat > "${PANEL_GUARD_UNIT}" <<UNIT
[Unit]
Description=DLSAuto: drop external access to the Dokploy panel port ${PANEL_PORT} (DOCKER-USER)
After=docker.service
Wants=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=${PANEL_GUARD_BIN}

[Install]
WantedBy=multi-user.target
UNIT
}

step_panel_port_guard() {
  log "Закрыть порт панели ${PANEL_PORT} снаружи (DOCKER-USER, юнит после docker.service)"
  write_panel_port_guard
  write_panel_port_unit
  systemctl daemon-reload
  systemctl enable dlsauto-panel-port-guard.service
  # restart, а не start: oneshot с RemainAfterExit при повторном прогоне скрипта
  # иначе не перевыполнится (правило могли удалить руками).
  if systemctl restart dlsauto-panel-port-guard.service; then
    PANEL_GUARD_OK=1
  else
    warn "Юнит не поставил правило: journalctl -u dlsauto-panel-port-guard"
    PANEL_GUARD_OK=0
  fi
}

print_summary() {
  local hardening_line root_line port_line
  if [ "${ROOT_KEY_ADDED}" -eq 1 ]; then
    root_line="Вход под root: по ключу из DEPLOY_PUBKEY (prohibit-password), запасной канал."
  else
    root_line="Вход под root: по ключам из /root/.ssh/authorized_keys (prohibit-password)."
  fi
  if [ "${PANEL_GUARD_OK}" -eq 1 ]; then
    port_line="порт ${PANEL_PORT} закрыт снаружи правилом в DOCKER-USER (юнит dlsauto-panel-port-guard)."
  else
    port_line="ВНИМАНИЕ: порт ${PANEL_PORT}, скорее всего, ОТКРЫТ из интернета, правило не встало (journalctl -u dlsauto-panel-port-guard)."
  fi
  if [ "${HARDENING_APPLIED}" -eq 1 ]; then
    hardening_line="Парольный вход по SSH ОТКЛЮЧЁН (ключ deploy установлен)."
  else
    hardening_line="Парольный вход по SSH пока ВКЛЮЧЁН — ключа deploy не было; поставьте ключ и запустите скрипт ещё раз."
  fi

  # A heredoc does not interpret escapes: the coloured banner goes via printf.
  local bar='===================================================================='
  printf '\n\033[1;32m%s\033[0m\n\033[1;32m%s\033[0m\n\033[1;32m%s\033[0m\n' \
    "${bar}" ' DLSAuto — первичная настройка сервера завершена.' "${bar}"
  cat <<EOF

  SSH: ${hardening_line}
  ${root_line}
  Панель Dokploy: ${port_line}
  Штатно дальше работаем под '${DEPLOY_USER}' (sudo для привилегий).

Что сделать дальше:

  1. В ЭТОЙ (root) сессии задайте пароль '${DEPLOY_USER}' — без него sudo под
     '${DEPLOY_USER}' не работает (вход по паролю по SSH это НЕ включает):
       passwd ${DEPLOY_USER}

  2. ПРОВЕРИТЬ в НОВОМ окне, НЕ закрывая текущее:
       ssh ${DEPLOY_USER}@<server-ip>
       sudo -v        # спросит пароль из шага 1; без ошибки = sudo работает
     и запасной вход под root по ключу (тоже в новом окне):
       ssh root@<server-ip>
     Только убедившись, что оба входа и sudo работают, закрывайте текущее окно.

  3. Проверить снаружи, что порт панели закрыт (с вашей машины, НЕ через туннель):
       nc -zv -w 5 <server-ip> ${PANEL_PORT}
     Ждём «timed out» или «refused». «succeeded»/«open» — порт открыт, см.
     docs/DEPLOY.md §5. (ufw этот порт НЕ закрывает: Docker публикует порты в
     обход ufw.)

  4. Открыть Dokploy UI через SSH-туннель с вашей машины:
       ssh -L ${PANEL_PORT}:localhost:${PANEL_PORT} ${DEPLOY_USER}@<server-ip>
     затем в браузере: http://localhost:${PANEL_PORT}  (мастер первого входа Dokploy).

  5. Дальше — по инструкции docs/DEPLOY.md / deploy/README.md:
     подключить реестр GHCR, создать приложение prod из
     deploy/dokploy/prod.compose.yml, задать env, задеплоить.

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
  step_panel_port_guard
  print_summary
}

# Запуск как скрипта; при `source` (проверка шагов в контейнере) main не идёт.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
