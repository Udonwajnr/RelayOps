import { z } from 'zod';
import { isPrivateHost } from './connection-security.js';

const DEFAULT_FRONTEND_URL = 'http://localhost:3000';
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1)$/;

/** Parses "2:<base64>,1:<base64>". The first key encrypts; the others only decrypt. */
const encryptionKeysSchema = z.string().transform((value, ctx) => {
  const keys = new Map();
  for (const entry of value.split(',')) {
    const [, version, encoded] = /^([1-9]\d{0,8}):([A-Za-z0-9+/]{43}=)$/.exec(entry.trim()) ?? [];
    if (!version || keys.has(Number(version))) {
      ctx.addIssue({ code: 'custom', message: 'Expected version:base64 pairs with 32-byte keys' });
      return z.NEVER;
    }
    keys.set(Number(version), Buffer.from(encoded, 'base64'));
  }
  return { keys, activeVersion: keys.keys().next().value };
});

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    // 0 asks the OS for a free port, which the process-level tests rely on.
    PORT: z.coerce.number().int().min(0).max(65535).default(4000),
    FRONTEND_URL: z.url({ protocol: /^https?$/ }).optional(),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
    RATE_LIMIT_STORE: z.enum(['redis', 'memory']).optional(),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    JWT_SECRET: z.string().min(32),
    ENCRYPTION_KEYS: encryptionKeysSchema,
    EXECUTION_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
    WEBHOOK_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
    AUTH_ACCOUNT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
    // Per process. All processes together must stay below the server's limit.
    DATABASE_POOL_MAX: z.coerce.number().int().min(2).max(200).default(10),
    QUEUE_PREFIX: z.string().regex(/^[A-Za-z0-9_-]{1,50}$/).default('relayops-queue'),
    JOB_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
    JOB_BACKOFF_MS: z.coerce.number().int().min(100).max(600_000).default(5000),
    JOB_RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
    JOB_PUBLISH_INTERVAL_MS: z.coerce.number().int().min(50).default(1000),
    WORKER_EXECUTION_CONCURRENCY: z.coerce.number().int().min(1).max(200).default(10),
    WORKER_WEBHOOK_CONCURRENCY: z.coerce.number().int().min(1).max(200).default(10),
    WORKER_WORKFLOW_CONCURRENCY: z.coerce.number().int().min(1).max(200).default(10),
    WORKER_SCHEDULE_CONCURRENCY: z.coerce.number().int().min(1).max(200).default(5),
    // Longer than the longest request (30 s), so that running jobs can finish.
    WORKER_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(45_000),
    METRICS_ENABLED: z.enum(['true', 'false']).default('true'),
    METRICS_HOST: z.union([z.ipv4(), z.ipv6()]).default('127.0.0.1'),
    API_METRICS_PORT: z.coerce.number().int().min(0).max(65535).default(9464),
    WORKER_METRICS_PORT: z.coerce.number().int().min(0).max(65535).default(9465),
    METRICS_TOKEN: z.string().min(16).regex(/^[\x21-\x7e]+$/).optional(),
    // Set by the image build. Shows which version is running.
    APP_VERSION: z.string().max(100).default('development'),
    // Low values exist for tests only.
    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
    SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.FRONTEND_URL, {
    path: ['FRONTEND_URL'],
    message: 'Required in production',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.BCRYPT_COST >= 12, {
    path: ['BCRYPT_COST'],
    message: 'Must be at least 12 in production',
  })
  // Browsers send the refresh cookie over https only, except to localhost.
  .refine((env) => env.NODE_ENV !== 'production' || !env.FRONTEND_URL
    || env.FRONTEND_URL.startsWith('https:') || isPrivateHost(env.FRONTEND_URL), {
    path: ['FRONTEND_URL'],
    message: 'Must use https in production',
  })
  .refine((env) => env.NODE_ENV !== 'production' || isPrivateHost(env.DATABASE_URL)
    || new URL(env.DATABASE_URL).searchParams.get('sslmode') === 'verify-full', {
    path: ['DATABASE_URL'],
    message: 'Must end in sslmode=verify-full in production, unless the host is private',
  })
  .refine((env) => env.NODE_ENV !== 'production' || !env.REDIS_URL
    || env.REDIS_URL.startsWith('rediss:') || isPrivateHost(env.REDIS_URL), {
    path: ['REDIS_URL'],
    message: 'Must use rediss:// in production, unless the host is private',
  })
  // Other machines can reach any other address, so metrics then need a token.
  .refine((env) => LOOPBACK.test(env.METRICS_HOST) || env.METRICS_TOKEN, {
    path: ['METRICS_TOKEN'],
    message: 'Required when METRICS_HOST is not a loopback address',
  })
  .refine((env) => env.RATE_LIMIT_STORE !== 'redis' || env.REDIS_URL, {
    path: ['REDIS_URL'],
    message: 'Required when RATE_LIMIT_STORE is redis',
  })
  // Per-process limits must be a decision in production, not an oversight.
  .refine((env) => env.NODE_ENV !== 'production' || env.REDIS_URL || env.RATE_LIMIT_STORE, {
    path: ['RATE_LIMIT_STORE'],
    message: 'Set REDIS_URL, or accept single-instance limits with RATE_LIMIT_STORE=memory',
  });

/**
 * Validates raw environment variables and returns the application config.
 * Error messages name the variable but never include its value.
 */
export function loadConfig(source) {
  // `KEY=` in a .env file means "unset", not "empty string" (which coerces to 0).
  const provided = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== ''),
  );
  const result = envSchema.safeParse(provided);

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${problems}`);
  }

  const env = result.data;
  return Object.freeze({
    env: env.NODE_ENV,
    version: env.APP_VERSION,
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    // Browsers send an origin without path or trailing slash, so normalize to that.
    corsOrigin: new URL(env.FRONTEND_URL ?? DEFAULT_FRONTEND_URL).origin,
    trustProxyHops: env.TRUST_PROXY_HOPS,
    rateLimit: Object.freeze({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      max: env.RATE_LIMIT_MAX,
    }),
    // Null means rate limits are counted in this process only.
    redisUrl: env.RATE_LIMIT_STORE === 'memory' ? null : (env.REDIS_URL ?? null),
    // Null means this process cannot reach the queues.
    queueRedisUrl: env.REDIS_URL ?? null,
    queuePrefix: env.QUEUE_PREFIX,
    jobs: Object.freeze({
      maxAttempts: env.JOB_MAX_ATTEMPTS,
      backoffMs: env.JOB_BACKOFF_MS,
      retentionDays: env.JOB_RETENTION_DAYS,
    }),
    worker: Object.freeze({
      publishIntervalMs: env.JOB_PUBLISH_INTERVAL_MS,
      shutdownTimeoutMs: env.WORKER_SHUTDOWN_TIMEOUT_MS,
      executionConcurrency: env.WORKER_EXECUTION_CONCURRENCY,
      webhookConcurrency: env.WORKER_WEBHOOK_CONCURRENCY,
      workflowConcurrency: env.WORKER_WORKFLOW_CONCURRENCY,
      scheduleConcurrency: env.WORKER_SCHEDULE_CONCURRENCY,
    }),
    metrics: Object.freeze({
      enabled: env.METRICS_ENABLED === 'true',
      host: env.METRICS_HOST,
      apiPort: env.API_METRICS_PORT,
      workerPort: env.WORKER_METRICS_PORT,
      token: env.METRICS_TOKEN,
    }),
    databaseUrl: env.DATABASE_URL,
    databasePoolMax: env.DATABASE_POOL_MAX,
    accessToken: Object.freeze({
      secret: env.JWT_SECRET,
      ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    }),
    refreshTokenTtlMs: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    authRateLimit: Object.freeze({
      windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
      max: env.AUTH_RATE_LIMIT_MAX,
    }),
    // Failed logins per account
    accountRateLimit: Object.freeze({
      windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
      max: env.AUTH_ACCOUNT_RATE_LIMIT_MAX,
    }),
    encryption: env.ENCRYPTION_KEYS,
    // Per organization, per minute
    executionRateLimit: Object.freeze({ windowMs: 60_000, max: env.EXECUTION_RATE_LIMIT_MAX }),
    // Per endpoint and per IP address, per minute
    webhookRateLimit: Object.freeze({ windowMs: 60_000, max: env.WEBHOOK_RATE_LIMIT_MAX }),
    bcryptCost: env.BCRYPT_COST,
    shutdownTimeoutMs: env.SHUTDOWN_TIMEOUT_MS,
  });
}
