# Деплой в Yandex Cloud (ВМ + Docker Compose + Managed PostgreSQL)

Рабочий стенд: **http://51.250.88.255** (пока без домена и TLS).

## Архитектура

```
Интернет → 51.250.88.255:80 → Caddy (web)
                                 ├─ /            → client/dist
                                 ├─ /health      → proxy → api:3000
                                 ├─ /ready       → proxy → api:3000
                                 └─ /api/*       → proxy → api:3000
api → Yandex Managed PostgreSQL (TLS, порт 6432)
api → volume uploads (аватары)
```

## Созданные ресурсы

| Ресурс | ID / адрес |
|---|---|
| Облако | `b1gr0dirk5d0p56vjdj0` (`cloud-frost-886`) |
| Каталог | `b1gs1efs8948qtkd8ebb` (`studioflow`) |
| Зона | `ru-central1-a` |
| ВМ | `fhmkumsehotvkld0qf0f` (`studioflow-vm`), 2 vCPU / 4 ГБ / 20 ГБ HDD |
| Публичный IP | `51.250.88.255` (статический, `e9bv02pfirnmh4790r4b`) |
| Security group | `enpef9qtf8kiok50g23i` (`studioflow-sg`) |
| Managed PostgreSQL | `c9qdagc72f8k17t4e795` (`studioflow-pg`), PostgreSQL 17.12, `s2.micro`, 10 ГБ SSD |
| Хост БД | `rc1a-g8kd13es2sch9ukr.mdb.yandexcloud.net:6432` |
| Каталог приложения на ВМ | `/opt/studioflow` |

> Квоты нового аккаунта ограничены: SSD в зоне `a` — 10 ГБ, HDD — 20 ГБ. Поэтому ВМ на HDD 20 ГБ,
> а диск БД — 10 ГБ SSD.

## Доступ

- SSH: `ssh -i ~/.ssh/studioflow_yc yc-user@51.250.88.255`
  (ключ создан локально; публичная часть — в метаданных ВМ).
- Порты SG: `22` — только с IP владельца, `80`/`443` — всем; egress открыт.
- `.env` на ВМ: `/opt/studioflow/.env` (`chmod 600`) — `JWT_SECRET`, `DATABASE_URL`.
- Пароль БД хранится локально у владельца (не в репозитории). Для командной работы — перенести в
  Yandex Lockbox.
- Корневой сертификат Yandex Cloud для TLS к БД: `/opt/studioflow/certs/CA.pem`
  (`https://storage.yandexcloud.net/cloud-certs/CA.pem`).

## Почему в DATABASE_URL `sslrootcert`

Managed PostgreSQL требует TLS. Node-драйвер `pg` трактует `sslmode=require` как `verify-full`,
поэтому в строке подключения указаны `sslmode=verify-full&sslrootcert=/app/certs/CA.pem`, а CA
монтируется в контейнер из `certs/CA.pem`.

## Расширение btree_gist

Миграция `001` создаёт `btree_gist` (нужно для exclusion-constraint расписания). На managed-кластере
обычный пользователь не может создавать расширения, поэтому оно включено на уровне БД:

```bash
yc managed-postgresql database update studioflow --cluster-name studioflow-pg --extensions btree_gist
```

## Запуск и обновление

Первичный запуск (уже выполнен):

```bash
cd /opt/studioflow
sudo docker compose -f docker-compose.prod.yml build
sudo docker compose -f docker-compose.prod.yml up -d
```

Обновление после изменений в репозитории:

```bash
cd /opt/studioflow
sudo git pull
sudo docker compose -f docker-compose.prod.yml up -d --build
```

> `docker-compose.prod.yml`, `deploy/Caddyfile.prod` и `deploy/yc/env.prod.example` сейчас доставлены на ВМ
> копированием (scp), т.к. ветка деплоя может быть ещё не влита. После мержа удалите локальные копии
> этих трёх файлов перед `git pull`, чтобы Git не ругался на untracked-файлы.

Проверка:

```bash
curl -s http://127.0.0.1/health          # {"status":"ok"}
curl -s http://127.0.0.1/ready           # {"status":"ready","checks":{"database":"ok"}}
sudo docker compose -f docker-compose.prod.yml ps
sudo docker compose -f docker-compose.prod.yml logs --tail=50 api
```

## Домен и HTTPS

1. В DNS-провайдере: A-запись домена → `51.250.88.255`.
2. В `deploy/Caddyfile.prod` замените первую строку `:80` на домен, например `studio.example.com`.
3. `sudo docker compose -f docker-compose.prod.yml restart web` — Caddy сам получит сертификат
   Let's Encrypt (порты 80/443 уже открыты и проброшены).
4. Проверьте `https://<домен>/health`.

## Бэкапы

- Managed PostgreSQL: автоматические ежедневные бэкапы, хранение 7 дней (окно 03:00 UTC).
- Данные ВМ (в т.ч. аватары в volume `uploads`): снапшоты диска по расписанию — настроить в консоли.
- `.env` и SSH-ключ — хранить вне ВМ.

## Удаление стенда

```bash
yc managed-postgresql cluster delete studioflow-pg
yc compute instance delete studioflow-vm
yc vpc address delete studioflow-ip
yc vpc security-group delete studioflow-sg
```

## Ориентир по стоимости

ВМ 2 vCPU/4 ГБ + 20 ГБ HDD, Managed PostgreSQL `s2.micro` + 10 ГБ SSD, статический IP —
ориентировочно **4–7 тыс. ₽/мес** (проверяйте калькулятор Yandex Cloud; зависит от скидок и
тарификации дисков).
