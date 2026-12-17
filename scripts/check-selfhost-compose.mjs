import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Render the actual Compose file without reading a developer's .env or starting containers.
function render(overrides, envFile = '.env.selfhost.example') {
  const result = spawnSync(
    'docker',
    ['compose', '-f', 'docker-compose.yml', '--env-file', envFile, 'config', '--format', 'json'],
    {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: process.env.HOME, ...overrides },
    },
  );
  if (result.error) throw result.error;
  return result;
}

const credentials = {
  BETTER_AUTH_SECRET: 'a'.repeat(32),
  ENCRYPTION_KEY: 'b'.repeat(64),
  POSTGRES_PASSWORD: 'test-database-password',
  MINIO_ROOT_USER: 'test-admin',
  MINIO_ROOT_PASSWORD: 'test storage password',
};

for (const key of ['POSTGRES_PASSWORD', 'MINIO_ROOT_PASSWORD']) {
  // An unset variable, an empty override and the unedited template must all fail.
  for (const [file, value] of [
    ['/dev/null', undefined],
    ['/dev/null', ''],
    ['.env.selfhost.example', undefined],
  ]) {
    const result = render({ ...credentials, [key]: value }, file);
    assert.notEqual(result.status, 0, `Expected ${file} to require ${key}`);
    assert.match(result.stderr, new RegExp(key));
  }
}

function services(overrides = {}) {
  const result = render({ ...credentials, ...overrides });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).services;
}

const { postgres, minio, 'minio-init': init, app } = services();
for (const [service, ports] of [
  [postgres, [5432]],
  [minio, [9000, 9001]],
]) {
  assert.deepEqual(
    service.ports.map(({ host_ip, published, target }) => [host_ip, Number(published), target]),
    ports.map((port) => ['127.0.0.1', port, port]),
  );
}
assert.equal(postgres.environment.POSTGRES_PASSWORD, credentials.POSTGRES_PASSWORD);
assert.equal(new URL(app.environment.DATABASE_URL).password, credentials.POSTGRES_PASSWORD);
for (const service of [minio, init]) {
  assert.equal(service.environment.MINIO_ROOT_USER, credentials.MINIO_ROOT_USER);
  assert.equal(service.environment.MINIO_ROOT_PASSWORD, credentials.MINIO_ROOT_PASSWORD);
}
assert.equal(app.environment.MINIO_ACCESS_KEY, credentials.MINIO_ROOT_USER);
assert.equal(app.environment.MINIO_SECRET_KEY, credentials.MINIO_ROOT_PASSWORD);

const custom = services({ MINIO_ACCESS_KEY: 'test-app', MINIO_SECRET_KEY: 'test-app-secret' });
assert.equal(custom.app.environment.MINIO_ACCESS_KEY, 'test-app');
assert.equal(custom.app.environment.MINIO_SECRET_KEY, 'test-app-secret');
assert.equal(custom.minio.environment.MINIO_ROOT_PASSWORD, credentials.MINIO_ROOT_PASSWORD);
