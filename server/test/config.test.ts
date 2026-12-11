import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';

const baseEnv = {
  DATABASE_URL: 'postgres://postgres@127.0.0.1:5432/studioflow',
  JWT_SECRET: 'test-secret'
};

test('loadConfig по умолчанию включает info-логи', () => {
  const config = loadConfig({ ...baseEnv });
  assert.equal(config.logLevel, 'info');
});

test('loadConfig принимает допустимый LOG_LEVEL', () => {
  const config = loadConfig({ ...baseEnv, LOG_LEVEL: 'warn' });
  assert.equal(config.logLevel, 'warn');
});

test('loadConfig отклоняет неизвестный LOG_LEVEL', () => {
  assert.throws(
    () => loadConfig({ ...baseEnv, LOG_LEVEL: 'verbose' }),
    /LOG_LEVEL должен быть одним из/
  );
});
