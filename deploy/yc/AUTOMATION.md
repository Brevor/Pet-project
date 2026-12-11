# Автоматизация деплоя и развёртывания в Yandex Cloud

План правок от текущего состояния (ручной стенд: ВМ + Compose + Managed PostgreSQL,
http://51.250.88.255) к воспроизводимому IaC + CI/CD.

## Что уже есть

- `docker-compose.prod.yml` — API + Caddy без локальной БД, volume `uploads`, CA для TLS к БД;
- `deploy/Caddyfile.prod` — статика + прокси `/api/*` и `/health`;
- `deploy/yc/README.md` — ручной runbook (создание ВМ/БД/SG, миграции, домен);
- скрипт миграций при старте API (`deploy/entrypoint.sh` → `db/migrate.js`);
- healthcheck контейнера API и `GET /health` (статический).

Чего нет: IaC, CI/CD, реестра образов, управления секретами, `/ready`, блокировки миграций,
systemd/cloud-init, мониторинга, снапшотов, автоматического TLS.

---

## P0 — воспроизводимое развёртывание (без этого «руками»)

### 1. Terraform вместо ручных `yc`-команд
Файлы: `deploy/terraform/{versions,providers,variables,main,outputs}.tf`, модули
`network/`, `compute/`, `postgres/`, `registry/`, `dns/`, `lockbox/`.

- провайдер `yandex-cloud/yandex`;
- **импорт текущих ресурсов** (`terraform import`) — чтобы не плодить дубли:
  - `yandex_vpc_security_group`, `yandex_vpc_address`, `yandex_compute_instance`;
  - `yandex_mdb_postgresql_cluster`, `_database` (с `extension { name = "btree_gist" }`), `_user`;
  - при необходимости `yandex_container_registry`.
- backend: Object Storage (S3-совместимый) + блокировка состояния (`use_lockfile` или YDB);
- переменные: `cloud_id`, `folder_id`, `zone`, `domain`, `vm_cores/memory/disk`, `pg_preset/disk`,
  `image_family`, `ssh_public_key`; outputs: IP, FQDN БД, SSH-хост, URL.
- окружения: отдельные workspace/каталоги `dev` и `prod`.

**Готово, когда:** `terraform plan` после импорта пустой; `terraform apply` с нуля поднимает
эквивалентный стенд; квоты (SSD/HDD) вынесены в переменные и описаны.

### 2. Реестр образов и отказ от сборки на ВМ
- `yandex_container_registry` + сервисный аккаунт с `container-registry.images.pusher`;
- в `docker-compose.prod.yml` заменить `build:` на `image: cr.yandex/<registry>/studioflow-{api,web}:${IMAGE_TAG}`,
  `pull_policy: always`; сборка остаётся только для локальной разработки;
- теги immutable: `sha-<short>` и `vX.Y.Z`; `linux/amd64`.

**Готово, когда:** на ВМ нет `pnpm install`/`tsc`; деплой = `docker compose pull && up -d`.

### 3. CI: проверки на каждый PR
Файл: `.github/workflows/ci.yml`.

- `pnpm install --frozen-lockfile`, кэш pnpm-store;
- `pnpm typecheck` (server + client), `pnpm lint`, `prettier --check`;
- `pnpm test` с сервисом `postgres:18` (нужен `btree_gist`: официальный образ содержит contrib);
- `vite build` и `docker build` обоих образов (без push) как smoke сборки.

**Готово, когда:** PR не мержится при красном CI; наборы 83/83 воспроизводятся в CI.

### 4. CD: сборка → push → деплой → проверка → rollback
Файл: `.github/workflows/deploy.yml` (или `release.yml`).

- триггер: push в `main`/тег, `workflow_dispatch`; concurrency=1;
- buildx (кэш в registry), push двух образов с тегом коммита;
- деплой по SSH (или через systemd на ВМ): `docker compose pull && up -d`;
- health-gate: ждать `/health` и новый `/ready`, затем smoke-тест;
- rollback: при ошибке вернуть предыдущий `IMAGE_TAG` и `up -d`;
- секреты: `YC_SA_KEY_JSON`, `REGISTRY_ID`, `VM_HOST`, `SSH_PRIVATE_KEY` (GitHub Secrets).

**Готово, когда:** деплой одной кнопкой, без ручного ssh; откат автоматический.

### 5. Bootstrap ВМ: cloud-init + systemd
Файлы: `deploy/yc/cloud-init.yaml`, `deploy/systemd/studioflow.service`.

- установка Docker/Compose, `daemon.json` с лимитами логов (`max-size=10m`, `max-file=3`),
  swap 2 ГБ, `unattended-upgrades`, создание `/opt/studioflow`;
- systemd-юнит: `WorkingDirectory=/opt/studioflow`,
  `ExecStart=/usr/bin/docker compose -f docker-compose.prod.yml up -d`,
  `ExecStop=... down`, `Restart=unless-stopped`, автозапуск при ребуте;
- SSH-ключи — через метаданные (Terraform), без ручного `ssh-keygen` на хосте.

**Готово, когда:** после пересоздания ВМ стенд поднимается без ручных шагов.

### 6. Секреты в Lockbox
Файлы: `deploy/yc/fetch-secrets.sh`, `systemd` `ExecStartPre`.

- `yandex_lockbox_secret` с `JWT_SECRET` и `DATABASE_URL`;
- сервисный аккаунт ВМ с `lockbox.payloadViewer`, метаданные с ID секрета;
- перед `compose up` скрипт получает payload (`yc lockbox payload get`) и генерирует
  `/opt/studioflow/.env` (`chmod 600`), затем удаляет/перезаписывает при каждом старте;
- GitHub хранит только ключ SA для registry/деплоя.

**Готово, когда:** секретов нет в git, на диске ВМ — только сгенерированный `.env`;
ротация пароля БД не требует ручной правки файлов.

### 7. Домен, HTTPS и DNS в IaC
- `yandex_dns_zone` + `yandex_dns_recordset` A → статический IP;
- `deploy/Caddyfile.prod`: домен вместо `:80`, HTTPS, HSTS, редирект 80→443;
- SG 443 открыт (уже есть), 80 — для ACME.

**Готово, когда:** `https://<домен>` с валидным сертификатом, HTTP редиректит на HTTPS.

### 8. `/ready` и корректный healthcheck
Файлы: `server/src/app.ts`, `docker-compose.prod.yml`.

- `GET /ready` — `SELECT 1` в БД (таймаут 2 с), 503 при недоступности;
- healthcheck контейнера и деплой-гейт используют `/ready`, `/health` остаётся liveness.

**Готово, когда:** деплой не «зеленеет», пока БД недоступна.

---

## P1 — надёжность и эксплуатация

### 9. Миграции: блокировка и отдельный шаг
Файл: `server/src/db/migrate.ts`, `docker-compose.prod.yml`.

- `pg_advisory_lock` на время миграций (сейчас два API-контейнера могут мигрировать одновременно);
- отдельный one-off запуск перед деплоем (`docker compose run --rm api node dist/src/db/migrate.js`)
  или отдельный образ/сервис `migrate`;
- правило «миграции обратно совместимы» + бэкап перед деплоем.

### 10. Явная настройка SSL к PostgreSQL
Файлы: `server/src/db/pool.ts`, `server/src/config.ts`.

- не полагаться на трактовку `sslmode` в `pg-connection-string` (в pg v9 семантика изменится):
  читать `DB_SSL_CA`/`DB_SSL_REJECT_UNAUTHORIZED` и передавать `ssl: { ca, rejectUnauthorized }`;
- CA можно класть в образ на этапе сборки или монтировать (сейчас монтируется).

### 11. Логи и мониторинг
- включить логгер Fastify (`logger: true` в production, pino JSON) вместо `logger: false`;
- unified agent / Fluent Bit → Cloud Logging; метрики ВМ → Yandex Monitoring;
- алерты: CPU > 80%, диск > 85%, память > 90%, падение `/ready`, 5xx;
- retention логов и политика ротации Docker.

### 12. Бэкапы и восстановление
- Managed PG: retention 14–30 дней (сейчас 7), проверка restore раз в квартал;
- `yandex_compute_snapshot_schedule` для диска ВМ (volume `uploads` — часть диска);
- экспорт `.env`/секретов в Lockbox (не на диск).

### 13. Безопасность публичного стенда
- rate limit на `/auth/*` (Fastify rate-limit или Caddy);
- security headers/CSP в Caddy;
- SSH: не «текущий IP», а bastion/`yc compute ssh`/VPN; отдельный SG;
- отключить парольную аутентификацию, `fail2ban`/аудит;
- сканирование образов (Trivy) и `pnpm audit` в CI.

### 14. Скрипты эксплуатации
Файлы: `Makefile`, `scripts/deploy.sh`, `scripts/rollback.sh`, `scripts/smoke.sh`.

- `make deploy TAG=...`, `make migrate`, `make logs`, `make rollback`, `make smoke`;
- smoke: `/ready`, регистрация временного пользователя, создание студии, удаление через API/SQL;
- deploy-скрипт: `set -euo pipefail`, проверка версии образа, health-gate, откат.

---

## P2 — масштабирование и процессы

### 15. Zero-downtime и масштабирование
- 2 ВМ в Instance Group за Application Load Balancer (или rolling update группы);
- health checks ALB → `/ready`; JWT stateless — масштабирование горизонтальное;
- аватары вынести в Object Storage (S3) при >1 инстансе.

### 16. Staging
- отдельный каталог/workspace Terraform, свой домен (`staging.…`), те же образы;
- прогон миграций и smoke на staging до prod.

### 17. Качество и наблюдаемость процессов
- gitleaks/secret scanning в CI;
- E2E-набор против staging;
- бюджет и алерты в Billing, лейблы ресурсов, авто-stop dev-стенда;
- ADR по топологии деплоя и runbook инцидентов.

---

## Порядок и оценка

| Этап | Что даёт | Оценка |
|---|---|---|
| P0 (1–8) | воспроизводимость, CI/CD, секреты, HTTPS | 2–3 дня |
| P1 (9–14) | устойчивость, наблюдаемость, восстановление | 1–2 дня |
| P2 (15–17) | масштабирование, качество | 2–3 дня |

Начинать с: **импорт в Terraform + CI + registry + CD** (пункты 1–4) — они убирают ручной ssh
и делают деплой повторяемым; затем `/ready`, Lockbox, домен/TLS.

## Файлы, которые появятся/изменятся

```
.github/workflows/ci.yml
.github/workflows/deploy.yml
deploy/terraform/**/*.tf
deploy/terraform/terraform.tfvars.example
deploy/yc/cloud-init.yaml
deploy/yc/fetch-secrets.sh
deploy/systemd/studioflow.service
deploy/Caddyfile.prod            # домен, HTTPS, HSTS
docker-compose.prod.yml          # image:, /ready, logging, migrate
server/src/app.ts                # /ready, logger
server/src/db/pool.ts            # ssl
server/src/db/migrate.ts         # advisory lock
server/src/config.ts             # валидация новых env
Makefile
scripts/{deploy,rollback,smoke}.sh
```
