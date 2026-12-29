import { ownerConnectionUrls } from '../config/connection-security.js';
import { loadConfig as load } from '../config/env.js';

const required = {
  DATABASE_URL: 'postgresql://api:pw@localhost/relayops',
  JWT_SECRET: 's'.repeat(32),
  ENCRYPTION_KEYS: `1:${Buffer.alloc(32, 7).toString('base64')}`,
};
const loadConfig = (env) => load({ ...required, ...env });

describe('loadConfig', () => {
  test('applies defaults', () => {
    expect(loadConfig({})).toEqual({
      env: 'development',
      version: 'development',
      port: 4000,
      logLevel: 'info',
      corsOrigin: 'http://localhost:3000',
      trustProxyHops: 0,
      rateLimit: { windowMs: 60_000, max: 300 },
      redisUrl: null,
      queueRedisUrl: null,
      queuePrefix: 'relayops-queue',
      jobs: { maxAttempts: 5, backoffMs: 5000, retentionDays: 30 },
      worker: {
        publishIntervalMs: 1000,
        shutdownTimeoutMs: 45_000,
        executionConcurrency: 10,
        webhookConcurrency: 10,
        workflowConcurrency: 10,
        scheduleConcurrency: 5,
      },
      metrics: { enabled: true, host: '127.0.0.1', apiPort: 9464, workerPort: 9465, token: undefined },
      databaseUrl: required.DATABASE_URL,
      accessToken: { secret: required.JWT_SECRET, ttlSeconds: 900 },
      refreshTokenTtlMs: 30 * 24 * 60 * 60 * 1000,
      authRateLimit: { windowMs: 900_000, max: 20 },
      databasePoolMax: 10,
      accountRateLimit: { windowMs: 900_000, max: 30 },
      encryption: { keys: new Map([[1, Buffer.alloc(32, 7)]]), activeVersion: 1 },
      executionRateLimit: { windowMs: 60_000, max: 60 },
      webhookRateLimit: { windowMs: 60_000, max: 300 },
      bcryptCost: 12,
      shutdownTimeoutMs: 10_000,
    });
  });

  test('treats an empty value as unset', () => {
    expect(loadConfig({ PORT: '' }).port).toBe(4000);
  });

  test('normalizes FRONTEND_URL to an origin', () => {
    expect(loadConfig({ FRONTEND_URL: 'https://app.example.com/' }).corsOrigin).toBe(
      'https://app.example.com',
    );
  });

  test('requires FRONTEND_URL in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/FRONTEND_URL: Required/);
  });

  test('requires a database and a long enough signing secret', () => {
    expect(() => load({})).toThrow(/DATABASE_URL.*JWT_SECRET/);
    expect(() => loadConfig({ JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  test('reads encryption keys, with the first one active', () => {
    const encoded = Buffer.alloc(32, 7).toString('base64');
    const { encryption } = loadConfig({ ENCRYPTION_KEYS: `2:${encoded},1:${encoded}` });
    expect(encryption.activeVersion).toBe(2);
    expect([...encryption.keys.keys()]).toEqual([2, 1]);
    for (const invalid of ['1:short', encoded, `1:${encoded},1:${encoded}`]) {
      expect(() => loadConfig({ ENCRYPTION_KEYS: invalid })).toThrow(/ENCRYPTION_KEYS/);
    }
  });

  test('refuses weak password hashing in production', () => {
    const env = { NODE_ENV: 'production', FRONTEND_URL: 'https://a.example', BCRYPT_COST: '4', REDIS_URL: 'rediss://r.example' };
    expect(() => loadConfig(env)).toThrow(/BCRYPT_COST/);
  });

  test('makes per-process rate limits an explicit choice in production', () => {
    const production = { NODE_ENV: 'production', FRONTEND_URL: 'https://a.example' };
    expect(() => loadConfig(production)).toThrow(/RATE_LIMIT_STORE: Set REDIS_URL/);
    expect(loadConfig({ ...production, RATE_LIMIT_STORE: 'memory' }).redisUrl).toBeNull();
    // Rate limits in memory do not switch off the queues.
    const queuesOnly = { REDIS_URL: 'redis://r', RATE_LIMIT_STORE: 'memory' };
    expect(loadConfig(queuesOnly)).toMatchObject({ redisUrl: null, queueRedisUrl: 'redis://r' });
    expect(loadConfig({ ...production, REDIS_URL: 'rediss://r' }).redisUrl).toBe('rediss://r');
    expect(() => loadConfig({ RATE_LIMIT_STORE: 'redis' })).toThrow(/REDIS_URL/);
  });

  test('metrics need a token unless only this machine can reach them', () => {
    expect(loadConfig({ METRICS_HOST: '::1' }).metrics.host).toBe('::1');
    expect(() => loadConfig({ METRICS_HOST: '0.0.0.0' })).toThrow(/METRICS_TOKEN: Required/);
    expect(() => loadConfig({ METRICS_HOST: 'localhost' })).toThrow(/METRICS_HOST/);
    expect(() => loadConfig({ METRICS_TOKEN: 'short' })).toThrow(/METRICS_TOKEN/);
    const env = { METRICS_HOST: '0.0.0.0', METRICS_TOKEN: 't'.repeat(16), METRICS_ENABLED: 'false' };
    expect(loadConfig(env).metrics).toMatchObject({ enabled: false, host: '0.0.0.0' });
  });

  test('names every invalid variable without revealing its value', () => {
    const attempt = () => loadConfig({ PORT: 'hunter2', LOG_LEVEL: 'hunter3' });
    expect(attempt).toThrow(/PORT.*LOG_LEVEL/);
    expect(attempt).not.toThrow(/hunter/);
  });

  test('refuses unencrypted connections to other networks in production', () => {
    const production = {
      NODE_ENV: 'production',
      FRONTEND_URL: 'https://a.example',
      REDIS_URL: 'rediss://r.example',
      DATABASE_URL: 'postgresql://api:pw@db.example/relayops?sslmode=verify-full',
    };
    expect(loadConfig(production).env).toBe('production');
    const refuse = (env, problem) => {
      expect(() => loadConfig({ ...production, ...env })).toThrow(problem);
      // Messages end up in logs.
      expect(() => loadConfig({ ...production, ...env })).not.toThrow(/pw|\.example/);
    };
    refuse({ FRONTEND_URL: 'http://a.example' }, /FRONTEND_URL: Must use https/);
    refuse({ REDIS_URL: 'redis://:pw@r.example' }, /REDIS_URL: Must use rediss/);
    for (const query of ['', '?sslmode=require', '?sslmode=no-verify', '?sslmode=disable']) {
      refuse({ DATABASE_URL: `postgresql://api:pw@db.example/relayops${query}` }, /DATABASE_URL: .*verify-full/);
    }
    refuse({ DATABASE_URL: 'postgresql://api:pw@10.0.0.5/relayops' }, /DATABASE_URL/);
    // A container network, and this machine
    const local = { DATABASE_URL: 'postgresql://api:pw@postgres/relayops', REDIS_URL: 'redis://redis', FRONTEND_URL: 'http://localhost:3000' };
    expect(loadConfig({ ...production, ...local }).redisUrl).toBe('redis://redis');
  });
});

describe('ownerConnectionUrls', () => {
  test('makes both PostgreSQL clients check the certificate', () => {
    const { cli, driver } = ownerConnectionUrls('postgresql://o:p%40w@db.example/x?sslmode=verify-full&channel_binding=require');
    expect(cli).toBe('postgresql://o:p%40w@db.example/x?sslmode=require&channel_binding=require&sslaccept=strict');
    expect(driver).toBe('postgresql://o:p%40w@db.example/x?sslmode=verify-full&channel_binding=require');
  });

  test('leaves private hosts alone', () => {
    for (const host of ['127.0.0.1:5433', '[::1]', 'postgres', 'host.docker.internal']) {
      const url = `postgresql://o:p@${host}/x`;
      expect(ownerConnectionUrls(url)).toEqual({ cli: url, driver: url });
    }
    expect(ownerConnectionUrls('postgresql://o:p@internal.example/x').driver).toMatch(/verify-full/);
  });
});
