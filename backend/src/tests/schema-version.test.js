import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createPrismaClient } from '../database/client.js';
import { assertSchemaIsCurrent, requiredMigrations } from '../database/schema-version.js';
import { OWNER_URL, testEnv } from './helpers/test-env.js';

const app = createPrismaClient(testEnv.DATABASE_URL);
afterAll(() => app.$disconnect());

test('accepts a database with every migration, read as the restricted user', async () => {
  expect(await requiredMigrations()).toContain('20261231000000_workflows');
  await expect(assertSchemaIsCurrent(app)).resolves.toBeUndefined();
});

test('names what is missing', async () => {
  const required = [...(await requiredMigrations()), '20990101000000_later'];
  await expect(assertSchemaIsCurrent(app, required)).rejects.toThrow(/lacks migrations: 20990101000000_later\./);
});

test('accepts a database that is newer than the code, as after a rollback', async () => {
  await expect(assertSchemaIsCurrent(app, ['20261231000000_workflows'])).resolves.toBeUndefined();
});

test('does not count failed or rolled back migrations', async () => {
  const db = { $queryRaw: async () => [] };
  await expect(assertSchemaIsCurrent(db, ['a'])).rejects.toThrow(/lacks migrations: a/);
  const owner = createPrismaClient(OWNER_URL);
  const id = 'schema-version-test';
  try {
    await owner.$executeRaw`INSERT INTO _prisma_migrations (id, checksum, migration_name) VALUES (${id}, '', 'unfinished')`;
    await expect(assertSchemaIsCurrent(app, ['unfinished'])).rejects.toThrow(/unfinished/);
    await owner.$executeRaw`UPDATE _prisma_migrations SET finished_at = now(), rolled_back_at = now() WHERE id = ${id}`;
    await expect(assertSchemaIsCurrent(app, ['unfinished'])).rejects.toThrow(/unfinished/);
  } finally {
    await owner.$executeRaw`DELETE FROM _prisma_migrations WHERE id = ${id}`;
    await owner.$disconnect();
  }
});

test.each(['server.js', 'worker.js'])('%s does not start on a database without migrations', async (file) => {
  // The maintenance database exists everywhere and has no RelayOps tables.
  const url = Object.assign(new URL(testEnv.DATABASE_URL), { pathname: '/postgres' }).href;
  const child = spawn(process.execPath, [fileURLToPath(new URL(`../${file}`, import.meta.url))], {
    cwd: tmpdir(),
    env: { PATH: process.env.PATH, ...testEnv, PORT: '0', DATABASE_URL: url, REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379' },
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  const [code] = await once(child, 'close');
  expect(code).toBe(1);
  expect(output).toMatch(/Cannot read the applied migrations/);
});
