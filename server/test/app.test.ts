import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { buildApp } from '../src/app';
import { AppError } from '../src/errors';

test('GET /health отвечает 200 и status ok', async () => {
  const app = buildApp();
  const response = await app.inject({ method: 'GET', url: '/health' });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ok' });

  await app.close();
});

test('GET /ready без пула БД отвечает 503', async () => {
  const app = buildApp();
  const response = await app.inject({ method: 'GET', url: '/ready' });

  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), { status: 'unavailable', checks: { database: 'down' } });

  await app.close();
});

test('GET /ready проверяет БД и отвечает 200', async () => {
  const pool = {
    query: async () => ({ rows: [{ ok: 1 }] })
  } as unknown as Pool;
  const app = buildApp({ pool });
  const response = await app.inject({ method: 'GET', url: '/ready' });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ready', checks: { database: 'ok' } });

  await app.close();
});

test('GET /ready отвечает 503, если БД недоступна', async () => {
  const pool = {
    query: async () => {
      throw new Error('connect ECONNREFUSED');
    }
  } as unknown as Pool;
  const app = buildApp({ pool });
  const response = await app.inject({ method: 'GET', url: '/ready' });

  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), { status: 'unavailable', checks: { database: 'down' } });

  await app.close();
});

test('неизвестный маршрут отдаёт NOT_FOUND', async () => {
  const app = buildApp();
  const response = await app.inject({ method: 'GET', url: '/nope' });

  assert.equal(response.statusCode, 404);
  assert.equal(response.json().error.code, 'NOT_FOUND');

  await app.close();
});

test('AppError превращается в свой статус, код и details', async () => {
  const app = buildApp();
  app.get('/boom', async () => {
    throw new AppError(409, 'ROOM_IN_USE', 'Зал занят', { sessionCount: 2 });
  });

  const response = await app.inject({ method: 'GET', url: '/boom' });

  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.json(), {
    error: { code: 'ROOM_IN_USE', message: 'Зал занят', details: { sessionCount: 2 } }
  });

  await app.close();
});

test('битый JSON — 422 VALIDATION с details.fields, а не 500', async () => {
  const app = buildApp();
  app.post('/echo', async (request) => ({ body: request.body }));

  const response = await app.inject({
    method: 'POST',
    url: '/echo',
    headers: { 'content-type': 'application/json' },
    payload: '{"name": '
  });

  assert.equal(response.statusCode, 422);
  assert.equal(response.json().error.code, 'VALIDATION');
  assert.ok(response.json().error.details.fields.body);

  await app.close();
});

test('неожиданная ошибка — 500 INTERNAL без подробностей', async () => {
  const app = buildApp();
  app.get('/crash', async () => {
    throw new Error('пароль admin123 в тексте ошибки');
  });

  const response = await app.inject({ method: 'GET', url: '/crash' });

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.json(), {
    error: { code: 'INTERNAL', message: 'Внутренняя ошибка сервера' }
  });

  await app.close();
});
