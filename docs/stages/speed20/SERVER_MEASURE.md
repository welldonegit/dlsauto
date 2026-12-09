# Замер задержки на сервере stage (для владельца)

На стенде секундная задержка `/catalog` и 404 не воспроизводится (`MEASURE.md`,
шаг 1): страницы после простоя не ходят в БД, время уходит вне кода страниц.
Нужно понять, на каком слое stage теряется секунда: Cloudflare → Traefik → web.
Команды — на сервере по SSH; `<домен>`, `<логин>:<пароль>` (basic auth stage) —
подставить. Ничего не меняют.

## 1. Найти контейнер web и его адрес в сети

```bash
WEB=$(docker ps --format '{{.Names}}' | grep -i stage | grep -i web | head -1); echo $WEB
IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' $WEB | awk '{print $1}'); echo $IP
```

## 2. Три слоя одной серией (пауза перед каждым запросом)

```bash
U='<логин>:<пароль>'
t() { curl -s -o /dev/null -u "$U" -w "%{http_code} conn=%{time_connect} tls=%{time_appconnect} ttfb=%{time_starttransfer} total=%{time_total}\n" "$@"; }
for pause in 5 30 120; do for path in /catalog /net-takoi-storinky; do
  sleep $pause; echo "== pause $pause $path"
  echo -n "web напрямую:      "; t "http://$IP:3000$path"
  echo -n "через Traefik:     "; t --resolve stage.<домен>:443:127.0.0.1 "https://stage.<домен>$path"
  echo -n "через Cloudflare:  "; t "https://stage.<домен>$path"
done; done 2>&1 | tee /tmp/speed20-layers.txt
```

Читать так: медленно уже «web напрямую» → приложение/сервер; быстро напрямую, но
медленно через Traefik → Traefik/TLS; быстро через Traefik, медленно через
Cloudflare → соединение Cloudflare с сервером (handshake к origin после простоя).

## 3. Память и процессор сервера в это же время (второе окно SSH)

```bash
vmstat 5 | tee /tmp/speed20-vmstat.txt      # si/so ≠ 0 — сервер уходит в swap
docker stats --no-stream; free -m
```

Если в момент медленного ответа `si`/`so` больше нуля или `free` показывает почти
пустую память — причина в нехватке памяти (страницы web выгружены в swap).

## 4. Прислать

`/tmp/speed20-layers.txt`, `/tmp/speed20-vmstat.txt`, вывод `docker stats` и
`free -m`.
