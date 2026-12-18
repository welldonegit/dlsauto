# Скрытые товары прода — отчёт (Доводка 1, шаг 6)

Только чтение: сессия psql в режиме `default_transaction_read_only=on`, одни `SELECT`.
«Скрытый» = `status = hidden` **или** `lifecycle` ∈ `draft`, `awaiting_keycrm`
(как в `src/lib/rules/availability.ts`). Вывод:

1. всего скрытых; из них `status = hidden` с `needsReview` (импорт) и без него (скрыт руками); скрытые только по `lifecycle`;
2. разрез статус × lifecycle × needsReview;
3. причины проверки (`reviewReasons`; у товара их может быть несколько);
4. сочетания причин;
5. для справки — `needsReview`, но не скрыт.

CSV (артикул, название uk, статус, lifecycle, needsReview, причины, promId, количество,
цена, дата правки) — в `~/reports/hidden-<дата>.csv` на сервере и копия в
`~/DLSAuto-backups/` на Mac.

Проверено 18.12 на локальной базе (193 скрытых — локальная копия старше прода).

**Терминал Mac — одна команда целиком** (вставить всё, от `ssh` до последнего `EOF`):

```sh
ssh deploy@194.28.86.230 'bash -s' <<'EOF' && scp 'deploy@194.28.86.230:~/reports/hidden-*.csv' ~/DLSAuto-backups/ && ls -lh ~/DLSAuto-backups/hidden-*.csv
set -euo pipefail
PG=${PG:-$(docker ps --format '{{.Names}}' | grep -E '^dlsauto-prod-.*postgres' | head -1)}
echo "postgres: $PG"; mkdir -p ~/reports; F=~/reports/hidden-$(date +%F-%H%M).csv
q() { docker exec -i -e PGOPTIONS='-c default_transaction_read_only=on' "$PG" \
  sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1'; }
q <<'SQL'
\pset footer off
\echo '== 1. Hidden total (status=hidden OR lifecycle draft/awaiting_keycrm)'
WITH h AS (SELECT * FROM products WHERE status='hidden' OR lifecycle IN ('draft','awaiting_keycrm'))
SELECT count(*) AS hidden_total,
  count(*) FILTER (WHERE status='hidden') AS status_hidden,
  count(*) FILTER (WHERE status='hidden' AND needs_review) AS status_hidden_needs_review,
  count(*) FILTER (WHERE status='hidden' AND NOT needs_review) AS status_hidden_by_hand,
  count(*) FILTER (WHERE status<>'hidden') AS hidden_by_lifecycle_only
FROM h;
\echo '== 2. By status x lifecycle x needsReview'
SELECT status, lifecycle, needs_review, count(*) FROM products
WHERE status='hidden' OR lifecycle IN ('draft','awaiting_keycrm')
GROUP BY 1,2,3 ORDER BY 4 DESC;
\echo '== 3. Review reasons among hidden (a product can have several)'
SELECT coalesce(r.value::text,'(no reason)') AS reason, count(DISTINCT p.id) FROM products p
LEFT JOIN products_review_reasons r ON r.parent_id=p.id
WHERE p.status='hidden' OR p.lifecycle IN ('draft','awaiting_keycrm')
GROUP BY 1 ORDER BY 2 DESC;
\echo '== 4. Reason combinations among hidden'
SELECT reasons, count(*) FROM (
  SELECT p.id, coalesce(string_agg(r.value::text, '+' ORDER BY r.value::text),'(none)') AS reasons
  FROM products p LEFT JOIN products_review_reasons r ON r.parent_id=p.id
  WHERE p.status='hidden' OR p.lifecycle IN ('draft','awaiting_keycrm')
  GROUP BY p.id) x GROUP BY 1 ORDER BY 2 DESC;
\echo '== 5. needsReview but NOT hidden (for reference)'
SELECT count(*) AS needs_review_visible FROM products
WHERE needs_review AND status<>'hidden' AND lifecycle NOT IN ('draft','awaiting_keycrm');
SQL
q <<'SQL' > "$F"
\copy (SELECT p.sku, l.name, p.status, p.lifecycle, p.needs_review, (SELECT string_agg(r.value::text, '+' ORDER BY r."order") FROM products_review_reasons r WHERE r.parent_id=p.id) AS reasons, p.prom_id, p.quantity, p.price, p.updated_at::date AS updated FROM products p LEFT JOIN products_locales l ON l._parent_id=p.id AND l._locale='uk' WHERE p.status='hidden' OR p.lifecycle IN ('draft','awaiting_keycrm') ORDER BY p.sku) TO STDOUT WITH CSV HEADER
SQL
echo "CSV: $F — $(($(wc -l < "$F") - 1)) rows"
EOF
```

Вывод терминала (разделы 1–5) — разработчику; CSV — по запросу. Разбор — в следующей сессии.
