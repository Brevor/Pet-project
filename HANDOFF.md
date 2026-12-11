# HANDOFF: M17 завершён — точка остановки после T-97

> 2026-12-11 · Coder → следующая сессия

## Сделано
- **T-95**: `pnpm -C client build` снова проходит — убраны битые `client/node_modules`,
  зависимости синхронизированы `CI=true pnpm install --frozen-lockfile`.
- **T-96 (BAL-7)**: `GET /studios/:studioId/balances` — активные ученики студии с остатком,
  остаток считается из одного запроса журнала операций (без N+1); ученик → 403.
  UI «Балансы» переведён на новый эндпоинт.
- **T-97 (ACH-5)**: миграция 011 — `student_achievements.revoke_comment`; причина отзыва больше
  не перезаписывает комментарий выдачи. API отдаёт `comment` и `revokedComment`.
- **M17 закрыт**: `tsc` 0/0, eslint 0, `pnpm -C client build` 0, наборы **84/84**.

## Известные ограничения
- Локальный PostgreSQL-сервис (5432) не принимает новые соединения («could not fork new process»,
  postgres.exe блокируется Device Guard); тесты и миграции гоняются в контейнере
  `postgres:18-alpine` на порту 5433.
- **Боевая БД требует применения миграции 011** (`pnpm -C server db:migrate` при доступной БД).
- `node --test` в песочнице падает на spawn EPERM — наборы запускаются пофайлово.

## Проверки перед следующим шагом
```bash
pnpm typecheck
pnpm lint
pnpm test            # server: node --test "dist/test/**/*.test.js"
pnpm -C client build
```

## Правила
Одна задача за шаг, проверки (`tsc` 0/0, eslint 0, наборы) до коммита.
