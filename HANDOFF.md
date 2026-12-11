# HANDOFF: M18 — автоматизация деплоя в Yandex Cloud

> 2026-12-11 · Coder → следующая сессия

## 1. Где мы находимся

- Проект: `C:\Users\vfedu\Downloads\Pet-project\Github\Pet-project` (Windows, DSH).
- Ветка: **`feature/yc-deploy`** (запушена в `origin`, последний коммит `7cdb6a5`).
- `main` локально **впереди `origin/main` на 4 коммита** (они ушли только в ветку `feature/yc-deploy`);
  PR для ветки **ещё не открыт**. Перед продолжением стоит открыть PR и влить в `main`.
- Стенд развёрнут вручную и работает: **http://51.250.88.255** (HTTP, без домена).
- M17 закрыт (миграция 011, наборы 84/84). M18 — автоматизация деплоя — **предложен**:
  план `doc/tasks/deploy-plan.md`, бэклог `deploy/yc/AUTOMATION.md`, статус в `doc/tasks/progress.md` §4.17.

## 2. Что сделано в этой сессии

1. **Ручной деплой в Yandex Cloud**: ВМ Ubuntu 24.04 + Docker Compose + Managed PostgreSQL,
   Caddy раздаёт статику и проксирует `/api/*`, `/health`.
2. **Prod-конфигурация** (ветка):
   - `docker-compose.prod.yml` — API + Caddy без локальной БД, volume `uploads`, монтирование
     Yandex CA (`./certs/CA.pem:/app/certs/CA.pem:ro`);
   - `deploy/Caddyfile.prod` — `:80` (домен/HTTPS ещё не подключены);
   - `deploy/yc/README.md` — runbook ручного стенда;
   - `deploy/yc/env.prod.example` — шаблон `.env`.
3. **Планы**:
   - `deploy/yc/AUTOMATION.md` — бэклог автоматизации (P0/P1/P2);
   - `doc/tasks/deploy-plan.md` — M18: роли, задачи T-98…T-111, итерации, DoR/DoD, риски, решения D1–D6;
   - `doc/tasks/progress.md` — §4.17 M18, порядок работ, версия 1.14.0.

## 3. Облачные ресурсы (для `terraform import`)

| Ресурс | ID / адрес |
|---|---|
| Облако | `b1gr0dirk5d0p56vjdj0` (`cloud-frost-886`) |
| Каталог | `b1gs1efs8948qtkd8ebb` (`studioflow`) |
| Зона | `ru-central1-a` |
| Сеть / подсеть | `enp0o176l47aahtkqqj1` (`default`) / `e9b80lvqcr8lrebk4b4v` (`default-ru-central1-a`, 10.128.0.0/24) |
| Security group | `enpef9qtf8kiok50g23i` (`studioflow-sg`) |
| Статический IP | `e9bv02pfirnmh4790r4b`, **51.250.88.255** |
| ВМ | `fhmkumsehotvkld0qf0f` (`studioflow-vm`), 2 vCPU / 4 ГБ / 20 ГБ HDD, internal 10.128.0.24 |
| PostgreSQL | `c9qdagc72f8k17t4e795` (`studioflow-pg`), PG 17.12, `s2.micro` (2/8), 10 ГБ SSD, без public IP, без SG (доступ внутри VPC) |
| FQDN БД | `rc1a-g8kd13es2sch9ukr.mdb.yandexcloud.net:6432` |
| Каталог приложения на ВМ | `/opt/studioflow` |

## 4. Доступы и секреты

- SSH: `ssh -i ~/.ssh/studioflow_yc yc-user@51.250.88.255`
  (ключ лежит в `C:\Users\vfedu\.ssh\studioflow_yc`; публичная часть — в метаданных ВМ).
- SG: `22` — только с `195.170.198.120/32`, `80/443` — всем, egress открыт.
- `yc` CLI: `C:\Users\vfedu\yandex-cloud\bin\yc.exe`; профиль настроен через `yc init`
  (браузерная аутентификация). **OAuth-токены Яндекс отключены с 01.06.2026** — не использовать.
- `.env` на ВМ: `/opt/studioflow/.env` (`chmod 600`) — `JWT_SECRET`, `DATABASE_URL`.
- Пароль БД локально: `~/.ssh/studioflow_pg_password.txt`; JWT: `~/.ssh/studioflow_jwt.txt`.
- CA Yandex: `/opt/studioflow/certs/CA.pem`
  (источник `https://storage.yandexcloud.net/cloud-certs/CA.pem`).
- В git секретов нет; не коммитить.

## 5. Проверки (актуально на 2026-12-11)

Все проверки проходят на ветке `feature/yc-deploy`:

- `server tsc --noEmit` — 0, `client tsc --noEmit` — 0;
- eslint по репозиторию — 0;
- клиент: `vite build` ок (`index-B8jgMFg9.js`);
- серверные наборы: **84/84**.

Важно: **локальный PostgreSQL на `127.0.0.1:5432` неработоспособен** (порт открыт, но
`ECONNRESET`). Для тестов поднимайте временный контейнер:

```powershell
$env:Path = "C:\Users\vfedu\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin;" + $env:Path
docker run -d --rm --name studioflow-test-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=studioflow -p 5433:5432 postgres:18-alpine
# дождаться pg_isready, затем:
cd server
$env:DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/studioflow'
$env:MIGRATIONS_DIR='..\migrations'
node dist/src/db/migrate.js
node --test "dist/test/**/*.test.js"   # 84/84
docker stop studioflow-test-pg
```

Сборка/проверки (Node не в PATH):

```powershell
$env:Path = "C:\Users\vfedu\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin;" + $env:Path
cd server;  node ..\node_modules\typescript\bin\tsc
cd ../client; node ..\node_modules\typescript\bin\tsc --noEmit
cd ..; node node_modules\eslint\bin\eslint.js .
cd client; node ..\node_modules\vite\bin\vite.js build
```

Стенд: `curl http://51.250.88.255/health` → `{"status":"ok"}`; контейнеры `api` (healthy) и `web`.

## 6. Следующая задача — M18 Sprint 1

План: `doc/tasks/deploy-plan.md`. Перед стартом нужны решения D1–D6 (см. §8).

1. **T-98** — Terraform: сеть, SG, статический IP, ВМ, Managed PG (`extension btree_gist`),
   импорт текущих ресурсов (ID в §3), remote state в Object Storage.
   *Готово:* `plan` после импорта пустой; `apply` с нуля поднимает эквивалент.
2. **T-100** — `.github/workflows/ci.yml`: install, typecheck, lint, prettier, тесты с
   `postgres:18` (+`btree_gist`), client build, docker build без push.
3. **T-104** — `/ready` (ping БД, 503), pino-логгер JSON, валидация env, healthcheck контейнера
   по `/ready`. Файлы: `server/src/app.ts`, `config.ts`, `docker-compose.prod.yml`.

T-98 можно начинать без домена; размеры дисков зависят от D2.

## 7. Известные ловушки (проверено на практике)

- **Квоты нового аккаунта**: SSD в зоне `a` — 10 ГБ, HDD — 20 ГБ. ВМ создана с HDD 20 ГБ,
  диск PG — 10 ГБ SSD.
- **Managed PG**: минимальный пресет `s2.micro` (2/8). Попытка `b2.medium` завершилась
  `ERROR` операции; повтор с `s2.micro` + PG 17 прошёл.
- **`btree_gist`** на managed PG обычным пользователем не создаётся — включать на уровне БД:
  `yc managed-postgresql database update studioflow --cluster-name studioflow-pg --extensions btree_gist`.
- **TLS к PG**: `pg` трактует `sslmode=require` как `verify-full`; в `DATABASE_URL` —
  `sslmode=verify-full&sslrootcert=/app/certs/CA.pem`, CA монтируется в контейнер.
  T-106 переведёт это на явный `ssl` в коде (совместимость с pg v9).
- **Миграции** выполняются при старте API, без advisory lock (T-105); при нескольких репликах
  возможна гонка.
- **Логгер Fastify выключен** (`logger: false`) — T-104 включает JSON-логи.
- **Caddy** слушает `:80`; 443 проброшен, но домена нет — HTTPS появится в T-107.
- **SSH** ограничен текущим IP `195.170.198.120/32` — при смене IP доступ пропадёт (T-110: bastion).
- `docker compose` на ВМ запускается через `sudo`; `.env` принадлежит `yc-user`, читается root.
- Docker Hub доступен с ВМ (egress открыт), сборка образов на ВМ работает.

## 8. Решения, нужные от владельца (блокируют часть задач)

| # | Решение | Блокирует |
|---|---|---|
| D1 | Домен (FQDN) и доступ к DNS | T-107 (HTTPS) |
| D2 | Квоты/бюджет: просить SSD +30 ГБ или остаться на 10 ГБ | T-98 (размеры) |
| D3 | Staging сейчас или в M19 | T-112 |
| D4 | Модель SSH: bastion / `yc compute ssh` / allowlist | T-110 |
| D5 | Допустим простой 30–60 с при деплое | T-113 |
| D6 | Текущий стенд — прод или пересоздать из Terraform | T-98 |

## 9. Правила работы

- Одна задача за шаг, проверки (`tsc` 0/0, eslint 0, наборы) до коммита.
- Коммиты — conventional, по-русски (`feat(deploy): …`, `docs(tasks): …`).
- PR в `main`; не пушить в `main` напрямую. `gh` не установлен — PR создаётся через GitHub API,
  токен можно взять из `git credential fill` (не печатать в лог).
- Ветка `feature/yc-deploy` уже запушена; после открытия PR и мержа обновлять ВМ:
  `cd /opt/studioflow && sudo git pull && sudo docker compose -f docker-compose.prod.yml up -d --build`.
- Не коммитить `.env`, ключи, пароли и `certs/`.

## 10. Ориентир по стоимости

ВМ 2 vCPU/4 ГБ + 20 ГБ HDD, Managed PG `s2.micro` + 10 ГБ SSD, статический IP — **~4–7 тыс. ₽/мес**
(проверять калькулятор Yandex Cloud).
