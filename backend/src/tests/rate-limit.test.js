import { randomUUID } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { createRedisClient } from '../config/redis.js';
import { createLogger } from '../config/logger.js';
import { createRateLimiterFactory } from '../middleware/rate-limit.js';

const quiet = createLogger({ level: 'silent' });
const redis = createRedisClient(process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379', quiet);
// Accepts connections nowhere, so every command fails.
const deadRedis = createRedisClient('redis://127.0.0.1:1', quiet);
const env = `test-${randomUUID()}`;

beforeAll(() => redis.status === 'ready' || new Promise((resolve) => redis.once('ready', resolve)));
afterAll(async () => {
  const keys = await redis.keys(`relayops:${env}:*`);
  if (keys.length > 0) await redis.del(keys);
  redis.disconnect();
  deadRedis.disconnect();
});

/** One API instance. Instances with the same name share a limit only through Redis. */
function instance({ name, client = redis, logger = quiet, windowMs = 60_000 }) {
  const rateLimiter = createRateLimiterFactory({ redis: client, logger, env });
  const app = express();
  app.use(rateLimiter({ name, windowMs, max: 2 }));
  app.get('/', (req, res) => res.sendStatus(200));
  app.use((err, req, res, next) => res.sendStatus(err.statusCode));
  return async () => (await request(app).get('/')).status;
}

test('with Redis, two instances share one limit', async () => {
  const [a, b] = [instance({ name: 'shared' }), instance({ name: 'shared' })];
  expect([await a(), await b(), await a(), await b()]).toEqual([200, 200, 429, 429]);
});

test('counters expire with the window', async () => {
  const send = instance({ name: 'expiry', windowMs: 300 });
  expect([await send(), await send(), await send()]).toEqual([200, 200, 429]);
  await new Promise((resolve) => setTimeout(resolve, 350));
  expect(await send()).toBe(200);
});

test('without Redis, instances do not share a limit', async () => {
  const [a, b] = [instance({ name: 'm', client: null }), instance({ name: 'm', client: null })];
  expect([await a(), await a(), await a(), await b()]).toEqual([200, 200, 429, 200]);
});

test('an outage falls back to local limits and says so once', async () => {
  const warnings = [];
  const logger = { warn: (_, message) => warnings.push(message) };
  const send = instance({ name: 'outage', client: deadRedis, logger });
  expect([await send(), await send(), await send()]).toEqual([200, 200, 429]);
  expect(warnings).toEqual([expect.stringMatching(/per process until it recovers/)]);
});
