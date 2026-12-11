# HANDOFF: M18 Sprint 1 — CI, `/ready` и подготовка к деплою

> 2026-12-11 · Coder → следующая сессия

## 1. Где мы находимся

- Проект: `C:\Users\vfedu\Downloads\Pet-project\Github\Pet-project` (Windows, DSH).
- Ветка: **`feature/yc-deploy`**, запушена в `origin`.
- PR **#12** открыт в `main`: https://github.com/Brevor/Pet-project/pull/12
  (первый прогон CI — в процессе/зелёный, см. §5).
- M17 закрыт (миграция 011, наборы 84/84). **M18 начат**: T-100 и T-104 выполнены.
- Стенд развёрнут вручную и работает: **http://51.250.88.255** (HTTP, без домена).

## 2. Что сделано в этой сессии

1. **T-104 — готовность и логи**:
   - `GET /ready` — `SELECT 1` с таймаутом 2 с; 503 `{status:"unavailable",checks:{database:"down"}}`,
     при доступной БД — 200 `{status:"ready",checks:{database:"ok"}}`; `/health` остаётся liveness;
   - production-логгер pino (JSON) с request-id (`x-request-id`, метка `reqId`) и redaction
     `authorization`/`set-cookie`; в тестах логгер выключен;
   - `LOG_LEVEL` в `loadConfig` с проверкой допустимых значений; `.env.example` обновлён;
   - healthcheck API в `docker-compose.yml` и `docker-compose.prod.yml` переведён на `/ready`;
     `/ready` проксируется Caddy в обоих Caddyfile (иначе SPA отдавала бы 200 на любой путь).
2. **T-100 — CI**:
   - `.github/workflows/ci.yml`: install → typecheck → lint → Prettier (только изменённые в PR
     код/конфиги) → client build; отдельный job с `postgres:18` (+`btree_gist` из миграции 001),
     миграции и `pnpm test`; docker build api/web без push через buildx + GHA cache;
   - concurrency=1, отмена устаревших прогонов, `permissions: contents: read`.
3. **Prettier**: приведены к Prettier файлы, изменённые в ветке; таблицы `doc/` не
   переформатировались (иначе огромный diff). Repo-wide `prettier --check` пока не включён.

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

- `server tsc --noEmit` — 0, `client tsc --noEmit` — 0;
- eslint по репозиторию — 0;
- Prettier по изменённым в ветке файлам — 0;
- клиент: `vite build` ок (`index-B8jgMFg9.js`);
- серверные наборы: **90/90** (84 + 4 теста `/ready` + 3 теста `loadConfig`);
- CI PR #12: typecheck/lint/client build — ✅, тесты и docker build — см. вкладку Actions.

Локальный PostgreSQL на `127.0.0.1:5432` неработоспособен. Для тестов поднимайте контейнер:

```powershell
$env:Path = "C:\Users\vfedu\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin;" + $env:Path
docker run -d --rm --name studioflow-test-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=studioflow -p 5434:5432 postgres:18-alpine
# дождаться pg_isready, затем:
cd server
$env:DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5434/studioflow'
$env:MIGRATIONS_DIR='..\migrations'
node dist/src/db/migrate.js
$files = Get-ChildItem dist/test/*.test.js | ForEach-Object { $_.FullName }
node --test --test-isolation=none @files   # 90/90
docker stop studioflow-test-pg
```

`--test-isolation=none` обходит `spawn EPERM` в песочнице DSH. Сборка/проверки:

```powershell
$env:Path = "C:\Users\vfedu\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin;" + $env:Path
cd server;  node ..\node_modules\typescript\bin\tsc
cd ../client; node ..\node_modules\typescript\bin\tsc --noEmit
cd ..; node node_modules\eslint\bin\eslint.js .
cd client; node ..\node_modules\vite\bin\vite.js build
```

Стенд: `curl http://51.250.88.255/health` → `{"status":"ok"}`; контейнеры `api` (healthy) и `web`.
Новый `/ready` на стенде появится после мержа PR и обновления ВМ.

## 6. Следующая задача

1. Дождаться зелёного CI PR #12; при падении — поправить в этой же ветке.
2. Получить решения D1–D6 (§8). Без них можно делать **T-101** (cloud-init/systemd),
   **T-105** (advisory lock миграций) и **T-106** (явный SSL к PG); T-98 требует D2/D6.
3. После мержа — обновить стенд:
   `cd /opt/studioflow && sudo git pull && sudo docker compose -f docker-compose.prod.yml up -d --build`.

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
- **Логгер** теперь включён в non-test окружении (JSON pino); healthcheck смотрит `/ready`.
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

- Одна задача за шаг, проверки (`tsc` 0/0, eslint 0, Prettier, наборы) до коммита.
- Коммиты — conventional, по-русски (`feat(deploy): …`, `docs(tasks): …`).
- PR в `main`; не пушить в `main` напрямую. `gh` не установлен — PR создаётся через GitHub API,
  токен берётся из `git credential fill` (не печатать в лог).
- Repo-wide Prettier не включён: CI проверяет только файлы, изменённые в PR (код/конфиги).
- Не коммитить `.env`, ключи, пароли и `certs/`.

## 10. Ориентир по стоимости

ВМ 2 vCPU/4 ГБ + 20 ГБ HDD, Managed PG `s2.micro` + 10 ГБ SSD, статический IP — **~4–7 тыс. ₽/мес**
(проверять калькулятор Yandex Cloud).
