/**
 * Settings for tests, independent of any .env file. The database values match
 * docker-compose.yml; CI can override them.
 */
export const OWNER_URL =
  process.env.TEST_OWNER_DATABASE_URL ??
  'postgresql://relayops:relayops_dev_password@127.0.0.1:5433/relayops_test';

/**
 * Workers serve every organization in a database, so tests that run one get
 * their own. Otherwise they would take jobs from tests running in parallel.
 */
export const JOBS_OWNER_URL = OWNER_URL.replace(/_test$/, '_jobs_test');
export const WORKFLOWS_OWNER_URL = OWNER_URL.replace(/_test$/, '_workflows_test');

const appUrl = new URL(OWNER_URL);
appUrl.username = 'relayops_api_test';
appUrl.password = 'relayops_api_test_password';

export const testEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: appUrl.href,
  JWT_SECRET: 'test-only-secret-that-is-long-enough',
  ENCRYPTION_KEYS: `1:${Buffer.alloc(32, 1).toString('base64')}`,
  BCRYPT_COST: '4',
  RATE_LIMIT_MAX: '100000',
  AUTH_RATE_LIMIT_MAX: '100000',
  AUTH_ACCOUNT_RATE_LIMIT_MAX: '100000',
  EXECUTION_RATE_LIMIT_MAX: '100000',
  WEBHOOK_RATE_LIMIT_MAX: '100000',
  // Any free port: a running development stack uses the default ones.
  API_METRICS_PORT: '0',
  WORKER_METRICS_PORT: '0',
};

const workerEnv = (ownerUrl) => ({
  ...testEnv,
  DATABASE_URL: Object.assign(new URL(appUrl), { pathname: new URL(ownerUrl).pathname }).href,
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379',
  RATE_LIMIT_STORE: 'memory',
  QUEUE_PREFIX: `relayops-test-${process.pid}`,
  JOB_BACKOFF_MS: '100',
  JOB_MAX_ATTEMPTS: '3',
  JOB_PUBLISH_INTERVAL_MS: '50',
});
export const jobsEnv = workerEnv(JOBS_OWNER_URL);
export const workflowsEnv = workerEnv(WORKFLOWS_OWNER_URL);
