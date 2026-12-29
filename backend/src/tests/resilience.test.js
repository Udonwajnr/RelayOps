import request from 'supertest';
import { createPrismaClient } from '../database/client.js';
import { createApi, PASSWORD, uniqueEmail } from './helpers/api.js';
import { startTcpProxy } from './helpers/tcp-proxy.js';
import { createTestApp } from './helpers/test-app.js';
import { testEnv } from './helpers/test-env.js';

const prisma = createPrismaClient(testEnv.DATABASE_URL);
afterAll(() => prisma.$disconnect());

describe('PostgreSQL', () => {
  test('an outage gives 503 without details, and the API recovers by itself', async () => {
    const { hostname, port } = new URL(testEnv.DATABASE_URL);
    const proxy = await startTcpProxy({ host: hostname, port: Number(port) });
    const url = Object.assign(new URL(testEnv.DATABASE_URL), { host: `127.0.0.1:${proxy.port}` });
    const db = createPrismaClient(url.href);
    try {
      const { app, logs } = createTestApp({ prisma: db });
      const api = createApi(app);
      const user = await api.registerUser();
      const list = () => api.as(user).get('/organizations');
      await list().expect(200);

      proxy.cut();
      for (let i = 0; i < 3; i += 1) {
        const res = await list().expect(503);
        expect(res.body.error).toEqual({
          code: 'SERVICE_UNAVAILABLE',
          message: 'The service is temporarily unavailable, please try again',
          requestId: expect.any(String),
        });
      }
      await request(app).get('/health/live').expect(200);
      expect(logs.filter(({ res }) => res?.statusCode === 503)).toHaveLength(3);
      expect(JSON.stringify(logs)).not.toContain(new URL(testEnv.DATABASE_URL).password);

      proxy.restore();
      await list().expect(200);
    } finally {
      await db.$disconnect();
      await proxy.close();
    }
  });

  test('requests wait for a free connection, but not for ever', async () => {
    const db = createPrismaClient(testEnv.DATABASE_URL, { poolMax: 1 });
    try {
      const { app } = createTestApp({ prisma: db });
      const api = createApi(app);
      const user = await api.registerUser();
      const list = () => api.as(user).get('/organizations');
      const burst = await Promise.all(Array.from({ length: 20 }, list));
      expect(burst.map(({ status }) => status)).toEqual(Array(20).fill(200));

      let release;
      const held = db.$transaction((tx) => tx.$queryRaw`SELECT 1`.then(() => new Promise((resolve) => (release = resolve))), {
        timeout: 15_000,
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      const res = await list();
      release();
      await held;
      expect(res.body.error).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
      await list().expect(200);
    } finally {
      await db.$disconnect();
    }
  }, 15_000);

  test('the API role cannot hold a connection for ever', async () => {
    const [settings] = await prisma.$queryRaw`
      SELECT current_setting('statement_timeout') AS statement,
             current_setting('idle_in_transaction_session_timeout') AS idle`;
    expect(settings).toEqual({ statement: '30s', idle: '30s' });
  });
});

describe('password guessing', () => {
  const { app } = createTestApp({ prisma, env: { AUTH_ACCOUNT_RATE_LIMIT_MAX: '3' } });
  const api = createApi(app);
  const login = (email, password) => api.as().post('/auth/login', { email, password });

  test('failures are limited per account, whatever the address and case', async () => {
    const { email } = await api.registerUser();
    for (let i = 0; i < 3; i += 1) await login(email, 'wrong password').expect(401);
    const res = await login(email.toUpperCase(), 'wrong password').expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    // Another account is not affected.
    const other = await api.registerUser();
    await login(other.email, PASSWORD).expect(200);
  });

  test('successful logins do not count, and unknown accounts behave the same', async () => {
    const { email } = await api.registerUser();
    for (let i = 0; i < 5; i += 1) await login(email, PASSWORD).expect(200);
    const unknown = uniqueEmail();
    for (let i = 0; i < 3; i += 1) await login(unknown, 'wrong password').expect(401);
    await login(unknown, 'wrong password').expect(429);
  });
});
