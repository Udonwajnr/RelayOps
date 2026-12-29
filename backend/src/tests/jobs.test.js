import { spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import request from 'supertest';
import { loadConfig } from '../config/env.js';
import { createLogger } from '../config/logger.js';
import { createPrismaClient } from '../database/client.js';
import { reencryptSecrets } from '../database/reencrypt-secrets.js';
import { defaultConnectors } from '../modules/connectors/index.js';
import { createDispatcher } from '../modules/jobs/dispatcher.js';
import { defaultJobOptions, QUEUES } from '../queues/queue-config.js';
import { createMetrics } from '../observability/metrics.js';
import { createQueues } from '../queues/queues.js';
import { fingerprint } from '../utils/fingerprint.js';
import { createSecretBox } from '../utils/secret-box.js';
import { createWorkerRuntime } from '../workers/worker-runtime.js';
import { createApi } from './helpers/api.js';
import { createLocalHttpClient, startMockServer } from './helpers/mock-server.js';
import { startTcpProxy } from './helpers/tcp-proxy.js';
import { createTestApp } from './helpers/test-app.js';
import { waitFor } from './helpers/wait-for.js';
import { JOBS_OWNER_URL, jobsEnv } from './helpers/test-env.js';

const SECRET = 'sk_live_very-secret-value';
const INPUT_SECRET = 'customer-data-in-the-body';
const DEAD_REDIS = 'redis://127.0.0.1:1';
const prisma = createPrismaClient(jobsEnv.DATABASE_URL);
const ownerDb = createPrismaClient(JOBS_OWNER_URL);
const redis = new Redis(jobsEnv.REDIS_URL);
const quiet = createLogger({ level: 'silent' });
const httpClient = createLocalHttpClient();
const configOf = (env) => loadConfig({ ...jobsEnv, ...env });

let upstream;
let api;
let app;
let apiQueues;
let owner;
let organization;
let base;
const running = new Set();
const eventHandlers = [];

const queuesFor = (config, logger = quiet) =>
  createQueues({
    redisUrl: config.queueRedisUrl,
    prefix: config.queuePrefix,
    jobs: config.jobs,
    logger,
  });

function startWorker({ env, logs = [], handlers = eventHandlers, metrics, prisma: db = prisma } = {}) {
  const destination = { write: (line) => logs.push(JSON.parse(line)) };
  const runtime = createWorkerRuntime({
    config: configOf(env),
    logger: createLogger({ destination }),
    prisma: db,
    connectors: defaultConnectors,
    httpClient,
    webhookEventHandlers: handlers,
    metrics,
  });
  runtime.start();
  running.add(runtime);
  return runtime;
}
async function stopWorker(runtime) {
  running.delete(runtime);
  await runtime.close();
}

beforeAll(async () => {
  upstream = await startMockServer();
  apiQueues = queuesFor(configOf());
  ({ app } = createTestApp({ prisma, httpClient, env: jobsEnv, queues: apiQueues }));
  api = createApi(app);
  owner = await api.registerUser('owner');
  organization = await api.createOrganization(owner);
  base = `/organizations/${organization.id}`;
});
beforeEach(() => {
  upstream.reset();
  eventHandlers.length = 0;
});
afterEach(async () => {
  await Promise.all([...running].map(stopWorker));
  // Jobs left unfinished on purpose must not reach the next test's worker.
  await ownerDb.backgroundJob.deleteMany();
  await ownerDb.jobSchedule.deleteMany();
  const keys = await redis.keys(`${jobsEnv.QUEUE_PREFIX}:*`);
  if (keys.length > 0) await redis.del(keys);
});
afterAll(async () => {
  await apiQueues.close();
  redis.disconnect();
  await Promise.all([prisma.$disconnect(), ownerDb.$disconnect(), upstream.close()]);
});

const inOrganization = (id = organization.id) => `organizationId=${id}`;
async function createIntegration({ config, credentials } = {}) {
  const body = {
    connector: 'rest',
    name: `i-${randomUUID()}`,
    config: { baseUrl: upstream.url, ...config },
  };
  const { data } = (await api.as(owner).post(`${base}/integrations`, body).expect(201)).body;
  const path = `${base}/integrations/${data.id}`;
  if (credentials) await api.as(owner).put(`${path}/credentials`, credentials).expect(200);
  return { ...data, path };
}
const submit = (integration, { runAt, ...input } = {}, client = api) =>
  client
    .as(owner)
    .post(`${integration.path}/jobs`, { request: { method: 'GET', path: '/items', ...input }, runAt });
const enqueue = async (integration, input) =>
  (await submit(integration, input).expect(202)).body.data;
const getJob = async (id) =>
  (await api.as(owner).get(`/jobs/${id}?${inOrganization()}`).expect(200)).body.data;
const cancel = (id) => api.as(owner).post(`/jobs/${id}/cancel?${inOrganization()}`);
const finished = (id) =>
  waitFor(async () => {
    const job = await getJob(id);
    return ['COMPLETED', 'FAILED', 'CANCELLED'].includes(job.status) && job;
  });
const executionsOf = (integration) =>
  ownerDb.integrationExecution.findMany({
    where: { integrationId: integration.id },
    orderBy: { id: 'asc' },
  });
const bullJob = async (queue, id) => {
  const inspector = new Queue(queue, { connection: redis, prefix: jobsEnv.QUEUE_PREFIX });
  try {
    return await inspector.getJob(id);
  } finally {
    await inspector.close();
  }
};
const age = (id, ms, data) => {
  const past = new Date(Date.now() - ms);
  return ownerDb.backgroundJob.update({
    where: { id },
    data: { publishedAt: past, scheduledFor: past, updatedAt: past, ...data },
  });
};

describe('execution jobs', () => {
  test('run in a worker, and leave no input or credentials behind', async () => {
    const credentials = { type: 'BEARER', token: SECRET };
    const integration = await createIntegration({ credentials });
    const input = { method: 'POST', path: '/orders', body: { note: INPUT_SECRET } };
    const job = await enqueue(integration, input);
    expect(job).toMatchObject({
      queue: 'integration-executions',
      type: 'integration.execute',
      status: 'QUEUED',
      attempts: 0,
      integrationId: integration.id,
      requestedById: owner.id,
    });
    const stored = await ownerDb.backgroundJob.findUnique({ where: { id: job.id } });
    expect(stored.inputCiphertext).toBeTruthy();
    expect(JSON.stringify(stored)).not.toContain(INPUT_SECRET);
    expect(upstream.requests).toHaveLength(0);

    const logs = [];
    startWorker({ logs });
    const done = await finished(job.id);
    expect(done).toMatchObject({ status: 'COMPLETED', attempts: 1, error: null });
    expect(done.startedAt && done.finishedAt).toBeTruthy();
    expect(upstream.requests).toHaveLength(1);
    expect(upstream.requests[0].headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(JSON.parse(upstream.requests[0].body)).toEqual({ note: INPUT_SECRET });

    const [execution] = await executionsOf(integration);
    expect(execution).toMatchObject({ id: done.executionId, trigger: 'JOB', status: 'SUCCEEDED' });
    const after = await ownerDb.backgroundJob.findUnique({ where: { id: job.id } });
    expect([after.inputCiphertext, after.keyVersion]).toEqual([null, null]);

    // Redis gets identifiers only.
    const published = await waitFor(() => bullJob(QUEUES.executions, job.id));
    expect(Object.keys(published.data).sort()).toEqual(['jobId', 'organizationId', 'requestId']);
    const messages = logs.filter(({ jobId }) => jobId === job.id).map(({ msg }) => msg);
    expect(messages).toEqual(expect.arrayContaining(['Job enqueued', 'Job started', 'Job completed']));
    expect(JSON.stringify(logs)).not.toContain(SECRET);
    expect(JSON.stringify(logs)).not.toContain(INPUT_SECRET);
  });

  test('the database refuses to keep input in the history', async () => {
    const job = await enqueue(await createIntegration());
    await expect(
      ownerDb.backgroundJob.update({ where: { id: job.id }, data: { status: 'COMPLETED' } }),
    ).rejects.toThrow(/background_jobs_input_erased/);
  });

  test('a GET is retried after temporary failures, once per attempt', async () => {
    // The integration's own retries must not multiply with the queue's.
    const integration = await createIntegration({ config: { retry: { maxAttempts: 4, baseDelayMs: 50 } } });
    upstream.handler = (_, res) => upstream.json(res, upstream.requests.length < 3 ? 503 : 200, {});
    const logs = [];
    startWorker({ logs });
    const job = await finished((await enqueue(integration)).id);
    expect(job).toMatchObject({ status: 'COMPLETED', attempts: 3, error: null });
    expect(upstream.requests).toHaveLength(3);
    const statuses = (await executionsOf(integration)).map(({ status }) => status);
    expect(statuses).toEqual(['FAILED', 'FAILED', 'SUCCEEDED']);
    expect(logs.filter(({ msg }) => msg === 'Job will be retried')).toHaveLength(2);
  });

  test('a job that keeps failing ends as FAILED and can be inspected', async () => {
    upstream.handler = (_, res) => upstream.json(res, 500, {});
    startWorker();
    const job = await finished((await enqueue(await createIntegration())).id);
    expect(job).toMatchObject({ status: 'FAILED', attempts: 3, error: { code: 'UPSTREAM_ERROR' } });
    const list = await api.as(owner).get(`/jobs?${inOrganization()}&status=FAILED`).expect(200);
    expect(list.body.data).toContainEqual(job);
    const published = await waitFor(async () => {
      const found = await bullJob(QUEUES.executions, job.id);
      return found?.finishedOn && found;
    });
    expect(published.failedReason).toBe('UPSTREAM_ERROR');
  });

  test.each([
    ['a POST, whose effect may have happened', { method: 'POST', body: {} }, 503, 'UPSTREAM_ERROR'],
    ['a rejected GET', {}, 404, 'UPSTREAM_REJECTED'],
  ])('is not retried: %s', async (_, input, status, code) => {
    upstream.handler = (req, res) => upstream.json(res, status, {});
    startWorker();
    const job = await finished((await enqueue(await createIntegration(), input)).id);
    expect(job).toMatchObject({ status: 'FAILED', attempts: 1, error: { code } });
    expect(upstream.requests).toHaveLength(1);
  });

  test('an integration disabled in the meantime is not called', async () => {
    const integration = await createIntegration();
    const job = await enqueue(integration);
    await api.as(owner).patch(integration.path, { enabled: false }).expect(200);
    startWorker();
    expect(await finished(job.id)).toMatchObject({
      status: 'FAILED',
      attempts: 1,
      error: { code: 'INTEGRATION_DISABLED' },
    });
    expect(upstream.requests).toHaveLength(0);
    // Problems that exist already are reported when submitting.
    await submit(integration).expect(409);
  });

  test('delays grow exponentially, with jitter', async () => {
    const options = defaultJobOptions({ maxAttempts: 5, backoffMs: 5000 });
    expect(options[QUEUES.executions]).toMatchObject({
      attempts: 5,
      backoff: { type: 'exponential', delay: 5000, jitter: 0.5 },
    });
    const times = [];
    upstream.handler = (_, res) => {
      times.push(Date.now());
      upstream.json(res, 503, {});
    };
    startWorker({ env: { JOB_BACKOFF_MS: '400' } });
    const { id } = await enqueue(await createIntegration());
    await finished(id);
    expect(await bullJob(QUEUES.executions, id)).toMatchObject({
      opts: { attempts: 3, backoff: { type: 'exponential', delay: 400, jitter: 0.5 } },
    });
    // Between half and all of 400 ms, then of 800 ms.
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(195);
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(395);
  });
});

describe('duplicates and crashes', () => {
  test('an idempotency key creates one job, also for simultaneous requests', async () => {
    const integration = await createIntegration();
    const key = randomUUID();
    const send = (input) => submit(integration, input).set('Idempotency-Key', key);
    const responses = await Promise.all([send(), send(), send()]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 200, 202]);
    expect(new Set(responses.map(({ body }) => body.data.id)).size).toBe(1);
    const conflict = await send({ path: '/other' }).expect(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  test('publishing twice, or delivering a finished job again, sends nothing twice', async () => {
    const integration = await createIntegration();
    const { id } = await enqueue(integration, { method: 'POST', body: {} });
    const worker = startWorker();
    await finished(id);
    await waitFor(async () => (await bullJob(QUEUES.executions, id))?.finishedOn);
    await apiQueues.remove(QUEUES.executions, id);
    await ownerDb.backgroundJob.update({ where: { id }, data: { publishedAt: null } });
    const again = {
      id,
      organizationId: organization.id,
      type: 'integration.execute',
      maxAttempts: 3,
      scheduledFor: new Date(),
    };
    await worker.queues.publish(QUEUES.executions, [again, again]);
    await waitFor(async () => (await bullJob(QUEUES.executions, id))?.finishedOn);
    expect(upstream.requests).toHaveLength(1);
    expect((await getJob(id)).attempts).toBe(1);
  });

  /** Leaves the state of a worker that died after recording the execution. */
  async function crashDuring(integration, input) {
    const job = await enqueue(integration, input);
    const isGet = (input?.method ?? 'GET') === 'GET';
    await ownerDb.integrationExecution.create({
      data: {
        organizationId: organization.id,
        integrationId: integration.id,
        trigger: 'JOB',
        method: input?.method ?? 'GET',
        url: upstream.url,
        requestMeta: {},
        requestFingerprint: 'overwritten below',
        idempotencyKey: isGet ? `job:${job.id}:1` : `job:${job.id}`,
      },
    });
    await ownerDb.backgroundJob.update({
      where: { id: job.id },
      data: { status: 'ACTIVE', attempts: 1, startedAt: new Date() },
    });
    return job;
  }

  test('after a crash a POST is not sent again, because its outcome is unknown', async () => {
    const integration = await createIntegration();
    const input = { method: 'POST', path: '/items', body: { n: 1 } };
    const job = await crashDuring(integration, input);
    const parsed = { method: 'POST', path: '/items', query: {}, headers: {}, body: { n: 1 } };
    const requestFingerprint = fingerprint({ integrationId: integration.id, input: parsed });
    await ownerDb.integrationExecution.updateMany({
      where: { integrationId: integration.id },
      data: { requestFingerprint },
    });
    await age(job.id, 10 * 60_000);
    const worker = startWorker();
    await waitFor(() => worker.queues.isReady());
    expect(await worker.dispatcher.republishLostJobs()).toBe(1);
    expect(await finished(job.id)).toMatchObject({
      status: 'FAILED',
      attempts: 2,
      error: { code: 'OUTCOME_UNKNOWN' },
    });
    expect(upstream.requests).toHaveLength(0);
  });

  test('after a crash a GET runs again', async () => {
    const integration = await createIntegration();
    const job = await crashDuring(integration);
    await age(job.id, 10 * 60_000);
    const worker = startWorker();
    await waitFor(() => worker.queues.isReady());
    await worker.dispatcher.republishLostJobs();
    expect(await finished(job.id)).toMatchObject({ status: 'COMPLETED', attempts: 2 });
  });

  test('a job that kills its worker every time is given up', async () => {
    const job = await enqueue(await createIntegration());
    await ownerDb.backgroundJob.update({
      where: { id: job.id },
      data: { status: 'ACTIVE', attempts: 3, publishedAt: null },
    });
    await age(job.id, 10 * 60_000);
    const worker = startWorker();
    await waitFor(() => worker.queues.isReady());
    await worker.dispatcher.republishLostJobs();
    expect(await finished(job.id)).toMatchObject({ status: 'FAILED', error: { code: 'WORKER_LOST' } });
    expect(upstream.requests).toHaveLength(0);
  });
});

describe('delays and cancellation', () => {
  test('a delayed job runs when it is due, not before', async () => {
    const runAt = new Date(Date.now() + 1200).toISOString();
    const { id } = await enqueue(await createIntegration(), { runAt });
    let calledAt;
    upstream.handler = (_, res) => {
      calledAt = Date.now();
      upstream.json(res, 200, {});
    };
    startWorker();
    expect((await waitFor(() => bullJob(QUEUES.executions, id))).delay).toBeGreaterThan(0);
    expect((await finished(id)).scheduledFor).toBe(runAt);
    expect(calledAt).toBeGreaterThanOrEqual(Date.parse(runAt));
  });

  test.each([
    ['the past', new Date(Date.now() - 60_000).toISOString()],
    ['more than a year ahead', new Date(Date.now() + 400 * 86_400_000).toISOString()],
    ['not a date', 'tomorrow'],
  ])('a run time is refused when it is %s', async (_, runAt) => {
    await submit(await createIntegration(), { runAt }).expect(400);
  });

  test('a waiting job can be cancelled, a finished one cannot', async () => {
    const integration = await createIntegration();
    const worker = startWorker();
    const { id } = await enqueue(integration, { runAt: new Date(Date.now() + 600).toISOString() });
    await waitFor(() => bullJob(QUEUES.executions, id));
    expect((await cancel(id).expect(200)).body.data.status).toBe('CANCELLED');
    expect(await bullJob(QUEUES.executions, id)).toBeUndefined();
    const row = await ownerDb.backgroundJob.findUnique({ where: { id } });
    expect(row.inputCiphertext).toBeNull();
    expect((await cancel(id).expect(409)).body.error.code).toBe('JOB_NOT_CANCELLABLE');

    // Redis may still deliver it, for example if it was down while cancelling.
    const stale = { ...row, type: 'integration.execute', scheduledFor: new Date() };
    await worker.queues.publish(QUEUES.executions, [stale]);
    await waitFor(async () => (await bullJob(QUEUES.executions, id))?.finishedOn);
    expect(upstream.requests).toHaveLength(0);

    const done = await finished((await enqueue(integration)).id);
    await cancel(done.id).expect(409);
  });
});

describe('access', () => {
  test('other organizations can neither see nor cancel a job', async () => {
    const job = await enqueue(await createIntegration());
    const stranger = await api.registerUser('stranger');
    const theirs = await api.createOrganization(stranger);
    const as = api.as(stranger);
    for (const id of [organization.id, theirs.id]) {
      await as.get(`/jobs/${job.id}?${inOrganization(id)}`).expect(404);
      await as.post(`/jobs/${job.id}/cancel?${inOrganization(id)}`).expect(404);
    }
    await as.get(`/jobs?${inOrganization()}`).expect(404);
    await as.get(`/queues/health?${inOrganization()}`).expect(404);
    await as.get(`${base}/schedules`).expect(404);
    expect((await as.get(`/jobs?${inOrganization(theirs.id)}`).expect(200)).body.data).toEqual([]);
    const integrationId = job.integrationId;
    const request = { method: 'GET', path: '/' };
    const foreign = `/organizations/${theirs.id}/integrations/${integrationId}/jobs`;
    await as.post(foreign, { request }).expect(404);
    expect((await getJob(job.id)).status).toBe('QUEUED');
  });

  test('members may look, only administrators may act', async () => {
    const integration = await createIntegration();
    const job = await enqueue(integration);
    const member = api.as(await api.addMember(organization, owner, 'MEMBER'));
    await member.get(`/jobs/${job.id}?${inOrganization()}`).expect(200);
    await member.get(`/queues/health?${inOrganization()}`).expect(200);
    await member.post(`/jobs/${job.id}/cancel?${inOrganization()}`).expect(403);
    const request = { method: 'GET', path: '/' };
    await member.post(`${integration.path}/jobs`, { request }).expect(403);
    const schedule = { name: 's', pattern: '0 * * * *', request };
    await member.post(`${integration.path}/schedules`, schedule).expect(403);
    await api.as().get(`/jobs?${inOrganization()}`).expect(401);
    await api.as().get(`/queues/health?${inOrganization()}`).expect(401);
  });

  test('lists are filtered, paged and validated', async () => {
    const [a, b] = [await createIntegration(), await createIntegration()];
    const ids = [];
    for (const integration of [a, a, b]) ids.push((await enqueue(integration)).id);
    const list = async (query) =>
      (await api.as(owner).get(`/jobs?${inOrganization()}&${query}`).expect(200)).body;
    const ofA = await list(`integrationId=${a.id}`);
    expect(ofA.data.map(({ id }) => id)).toEqual([ids[1], ids[0]]);
    const first = await list('limit=2');
    const second = await list(`limit=2&cursor=${first.meta.nextCursor}`);
    expect([...first.data, ...second.data].map(({ id }) => id)).toEqual(ids.toReversed());
    expect((await list('queue=webhook-deliveries')).data).toEqual([]);
    expect((await list('status=COMPLETED')).data).toEqual([]);
    for (const query of ['', `${inOrganization()}&status=nope`, `${inOrganization()}&x=1`]) {
      await api.as(owner).get(`/jobs?${query}`).expect(400);
    }
    await api.as(owner).get(`/jobs/not-an-id?${inOrganization()}`).expect(400);
  });
});

describe('queue health', () => {
  const health = async (client = api) =>
    Object.fromEntries(
      (await client.as(owner).get(`/queues/health?${inOrganization()}`).expect(200)).body.data.map(
        ({ name, ...rest }) => [name, rest],
      ),
    );

  test('shows workers and the counts of one organization', async () => {
    const integration = await createIntegration();
    const stranger = await api.registerUser('busy');
    const theirs = await api.createOrganization(stranger);
    await ownerDb.backgroundJob.create({
      data: { organizationId: theirs.id, queue: QUEUES.executions, type: 'x', maxAttempts: 1 },
    });
    await enqueue(integration);
    const later = await enqueue(integration, { runAt: new Date(Date.now() + 3_600_000).toISOString() });
    await cancel((await enqueue(integration)).id).expect(200);
    const counts = { waiting: 1, active: 0, delayed: 1, completed: 0, failed: 0, cancelled: 1 };
    await waitFor(() => apiQueues.isReady());
    const before = await health();
    expect(before['integration-executions']).toEqual({ status: 'no_workers', counts });
    expect(before['maintenance-tasks']).toEqual({ status: 'no_workers', counts: null });

    const worker = startWorker();
    await waitFor(async () => (await health())['integration-executions'].counts.completed === 1);
    expect(await health()).toMatchObject({
      'integration-executions': { status: 'ok', counts: { waiting: 0, delayed: 1, completed: 1 } },
      'webhook-deliveries': { status: 'ok' },
      'scheduled-tasks': { status: 'ok', counts: null },
      'maintenance-tasks': { status: 'ok' },
    });
    // Operators see the whole platform, in the worker's log only.
    expect(await worker.queues.counts()).toMatchObject({
      'integration-executions': { waiting: 0, active: 0, delayed: 1, completed: expect.any(Number), failed: 1 },
    });
    expect(later.status).toBe('QUEUED');
  });

  test('without Redis the API still answers quickly, and accepts and cancels jobs', async () => {
    const lines = [];
    const logger = createLogger({ destination: { write: (line) => lines.push(line) } });
    const queues = queuesFor(configOf({ REDIS_URL: DEAD_REDIS }), logger);
    const offline = createApi(createTestApp({ prisma, httpClient, env: jobsEnv, queues }).app);
    const startedAt = Date.now();
    const report = await health(offline);
    expect(Object.values(report).map(({ status }) => status)).toEqual(Array(5).fill('unavailable'));
    const integration = await createIntegration();
    const { data } = (await submit(integration, {}, offline).expect(202)).body;
    await offline.as(owner).post(`/jobs/${data.id}/cancel?${inOrganization()}`).expect(200);
    expect(Date.now() - startedAt).toBeLessThan(2000);
    await expect(queues.publish(QUEUES.executions, [])).rejects.toThrow('Redis is not connected');
    await queues.close();
    // One line per outage, not one per reconnect attempt.
    expect(lines.filter((line) => line.includes('Redis connection failed'))).toHaveLength(1);
    expect(JSON.stringify(report)).not.toMatch(/127\.0\.0\.1|redis/i);
  });
});

describe('outages', () => {
  test('a worker resumes by itself, and jobs submitted meanwhile are not lost', async () => {
    const { hostname, port } = new URL(jobsEnv.REDIS_URL);
    const proxy = await startTcpProxy({ host: hostname, port: Number(port || 6379) });
    try {
      const integration = await createIntegration();
      const worker = startWorker({ env: { REDIS_URL: `redis://127.0.0.1:${proxy.port}` } });
      await finished((await enqueue(integration)).id);
      proxy.cut();
      await waitFor(() => !worker.queues.isReady());
      const job = await enqueue(integration);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect((await getJob(job.id)).status).toBe('QUEUED');
      proxy.restore();
      expect(await finished(job.id)).toMatchObject({ status: 'COMPLETED', attempts: 1 });
      await stopWorker(worker);
    } finally {
      await proxy.close();
    }
    // Stopping right after a reconnect can take BullMQ's blocking read of 5 seconds.
  }, 15_000);

  test('a job survives PostgreSQL going away before and while it runs', async () => {
    const { hostname, port } = new URL(jobsEnv.DATABASE_URL);
    const proxy = await startTcpProxy({ host: hostname, port: Number(port) });
    const url = Object.assign(new URL(jobsEnv.DATABASE_URL), { host: `127.0.0.1:${proxy.port}` });
    const workerDb = createPrismaClient(url.href);
    try {
      const integration = await createIntegration();
      const worker = startWorker({ prisma: workerDb });
      await finished((await enqueue(integration)).id);

      // The request is under way when the database disappears, so its result
      // cannot be recorded.
      let calls = 0;
      upstream.handler = (_, res) => {
        calls += 1;
        if (calls === 1) proxy.cut();
        upstream.json(res, 200, { ok: true });
      };
      const interrupted = await enqueue(integration);
      await waitFor(() => calls === 1);
      const meanwhile = await enqueue(integration);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect((await getJob(interrupted.id)).status).toBe('ACTIVE');
      expect((await getJob(meanwhile.id)).status).toBe('QUEUED');

      proxy.restore();
      expect((await finished(meanwhile.id)).status).toBe('COMPLETED');
      // BullMQ may have used up its attempts during the outage. Upkeep then
      // finds the job; it runs every minute, and here on request.
      await age(interrupted.id, 10 * 60_000);
      await waitFor(async () => {
        await worker.dispatcher.republishLostJobs();
        return (await getJob(interrupted.id)).status === 'COMPLETED';
      });
      await stopWorker(worker);
    } finally {
      await workerDb.$disconnect();
      await proxy.close();
    }
  }, 20_000);

  test('a job that Redis lost is found and runs', async () => {
    const integration = await createIntegration();
    const worker = startWorker();
    await waitFor(() => worker.queues.isReady());
    const job = await enqueue(integration, { runAt: new Date(Date.now() + 3_600_000).toISOString() });
    await waitFor(() => bullJob(QUEUES.executions, job.id));
    // Not due yet and still in Redis: nothing to do.
    expect(await worker.dispatcher.republishLostJobs()).toBe(0);
    await age(job.id, 10 * 60_000);
    expect(await worker.dispatcher.republishLostJobs()).toBe(0);
    await apiQueues.remove(QUEUES.executions, job.id);
    expect(await worker.dispatcher.republishLostJobs()).toBe(1);
    expect((await finished(job.id)).status).toBe('COMPLETED');
  });
});

describe('schedules', () => {
  const request = { method: 'GET', path: '/report' };
  const create = (integration, body = {}) =>
    api
      .as(owner)
      .post(`${integration.path}/schedules`, { name: 'Nightly', pattern: '0 3 * * *', request, ...body });

  test('are listed, unique and removable', async () => {
    const integration = await createIntegration();
    const { data } = (await create(integration, { timezone: 'Europe/Berlin' }).expect(201)).body;
    expect(data).toMatchObject({ pattern: '0 3 * * *', timezone: 'Europe/Berlin' });
    expect(JSON.stringify(data)).not.toMatch(/ciphertext|fingerprint/i);
    // The same work at the same time is a duplicate, whatever it is called.
    await create(integration, { timezone: 'Europe/Berlin', name: 'Other' }).expect(409);
    await create(integration).expect(201);
    expect((await api.as(owner).get(`${base}/schedules`).expect(200)).body.data).toHaveLength(2);
    await api.as(owner).delete(`${base}/schedules/${data.id}`).expect(204);
    await api.as(owner).delete(`${base}/schedules/${data.id}`).expect(404);
    await api.as(owner).delete(integration.path).expect(204);
    expect((await api.as(owner).get(`${base}/schedules`).expect(200)).body.data).toEqual([]);
  });

  test.each([
    ['a sixth field for seconds', { pattern: '* * * * * *' }],
    ['a date that never occurs', { pattern: '0 0 30 2 *' }],
    ['nonsense', { pattern: 'a b c d e' }],
    ['an unknown time zone', { timezone: 'Mars/Base' }],
    ['no request', { request: undefined }],
  ])('refuse %s', async (_, body) => {
    await create(await createIntegration(), body).expect(400);
  });

  test('are registered with BullMQ once, and removed after deletion', async () => {
    const integration = await createIntegration();
    const { id } = (await create(integration).expect(201)).body.data;
    const queues = queuesFor(configOf());
    await waitFor(() => queues.isReady());
    const dispatcher = createDispatcher({ prisma, queues, logger: quiet, retentionDays: 30 });
    try {
      await Promise.all([dispatcher.syncSchedules(), dispatcher.syncSchedules()]);
      const first = await queues.schedulesOf(QUEUES.schedules);
      expect([...first.keys()]).toEqual([id]);
      expect(first.get(id)).toMatchObject({ pattern: '0 3 * * *', tz: 'UTC' });
      await dispatcher.syncSchedules();
      expect((await queues.counts())[QUEUES.schedules].delayed).toBe(1);
      expect([...(await queues.schedulesOf(QUEUES.maintenance)).keys()].sort()).toEqual([
        'fail-interrupted-executions',
        'purge-expired-records',
        'republish-lost-jobs',
      ]);
      await api.as(owner).delete(`${base}/schedules/${id}`).expect(204);
      await dispatcher.syncSchedules();
      expect((await queues.schedulesOf(QUEUES.schedules)).size).toBe(0);
      expect((await queues.counts())[QUEUES.schedules].delayed).toBe(0);
    } finally {
      await queues.close();
    }
  });

  test('each tick creates one job, also when it is delivered twice', async () => {
    const integration = await createIntegration();
    const { id } = (await create(integration).expect(201)).body.data;
    const worker = startWorker();
    const tick = { organizationId: organization.id, scheduleId: id };
    const { scheduleService } = worker.services;
    await Promise.all([1000, 1000, 2000].map((tickAt) => scheduleService.trigger({ ...tick, tickAt })));
    expect(await ownerDb.backgroundJob.count({ where: { scheduleId: id } })).toBe(2);
    await scheduleService.trigger({ ...tick, scheduleId: randomUUID(), tickAt: 1 });

    // And through BullMQ itself, faster than the API would allow.
    await waitFor(() => worker.queues.isReady());
    await worker.queues.upsertSchedule(QUEUES.schedules, id, { every: 200 }, tick);
    await waitFor(async () => {
      const where = { integrationId: integration.id, trigger: 'SCHEDULE', status: 'SUCCEEDED' };
      return (await ownerDb.integrationExecution.count({ where })) >= 4;
    });
    expect(upstream.requests[0].url).toBe('/report');
  });
});

describe('webhook jobs', () => {
  async function deliver(body = JSON.stringify({ id: randomUUID(), total: 5 })) {
    const integration = await createIntegration();
    const secret = 'whsec-0123456789abcdef';
    const verification = { strategy: 'hmac-body', signatureHeader: 'x-signature' };
    const settings = { integrationId: integration.id, name: 'w', verification, signingSecret: secret };
    const webhook = (await api.as(owner).post(`${base}/webhooks`, settings).expect(201)).body.data;
    const send = () =>
      request(app)
        .post(webhook.path)
        .set('Content-Type', 'application/json')
        .set('X-Signature', createHmac('sha256', secret).update(body).digest('hex'))
        .send(body);
    await send();
    await send();
    const where = { endpointId: webhook.id };
    const event = await ownerDb.webhookEvent.findFirst({ where });
    const jobs = await ownerDb.backgroundJob.findMany({ where: { webhookEventId: event.id } });
    const reload = () => ownerDb.webhookEvent.findUnique({ where: { id: event.id } });
    return { webhook, event, jobs, reload };
  }

  test('a new event is handed to the handlers once, a repeated one is not', async () => {
    const received = [];
    eventHandlers.push(async (call) => received.push(call));
    const { webhook, event, jobs, reload } = await deliver('{"total":5}');
    expect(jobs).toHaveLength(1);
    startWorker();
    expect((await finished(jobs[0].id)).status).toBe('COMPLETED');
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      organizationId: organization.id,
      webhookId: webhook.id,
      event: { id: event.id, payload: { total: 5 } },
    });
    expect(await reload()).toMatchObject({ status: 'PROCESSED', processedAt: expect.any(Date) });
  });

  test('without handlers the event is not reported as processed', async () => {
    const { jobs, reload } = await deliver();
    startWorker();
    await finished(jobs[0].id);
    expect((await reload()).status).toBe('RECEIVED');
  });

  test('a failing handler is retried, then the event is marked failed', async () => {
    let calls = 0;
    eventHandlers.push(async () => {
      calls += 1;
      throw new Error('handler broke');
    });
    const { jobs, reload } = await deliver();
    startWorker();
    const job = await finished(jobs[0].id);
    expect(job).toMatchObject({ status: 'FAILED', attempts: 3, error: { code: 'INTERNAL_ERROR' } });
    expect(JSON.stringify(job)).not.toContain('handler broke');
    expect(calls).toBe(3);
    expect(await reload()).toMatchObject({ status: 'FAILED', failureReason: 'PROCESSING_FAILED' });
  });

  test('an unusable event creates no job', async () => {
    expect((await deliver('not json')).jobs).toHaveLength(0);
  });
});

describe('upkeep', () => {
  test('interrupted executions are closed, recent ones are left alone', async () => {
    const integration = await createIntegration();
    const add = (minutes) =>
      ownerDb.integrationExecution.create({
        data: {
          organizationId: organization.id,
          integrationId: integration.id,
          trigger: 'MANUAL',
          method: 'GET',
          url: upstream.url,
          requestMeta: {},
          requestFingerprint: 'x',
          startedAt: new Date(Date.now() - minutes * 60_000),
        },
      });
    await add(10);
    await add(1);
    const worker = startWorker();
    expect(await worker.dispatcher.failInterruptedExecutions()).toBe(1);
    const rows = await executionsOf(integration);
    expect(rows.map(({ status }) => status).sort()).toEqual(['FAILED', 'RUNNING']);
    expect(rows.find(({ status }) => status === 'FAILED').errorCode).toBe('INTERRUPTED');
  });

  test('only finished jobs and expired tokens past their retention are deleted', async () => {
    const days = (n) => new Date(Date.now() - n * 86_400_000);
    const add = (data) =>
      ownerDb.backgroundJob.create({
        data: { organizationId: organization.id, queue: 'q', type: 't', maxAttempts: 1, ...data },
      });
    await add({ status: 'COMPLETED', finishedAt: days(31) });
    const recent = await add({ status: 'FAILED', finishedAt: days(29) });
    const waiting = await add({ scheduledFor: days(40), createdAt: days(40), publishedAt: days(40) });
    const token = (expiresAt) =>
      ownerDb.refreshToken.create({
        data: { userId: owner.id, familyId: randomUUID(), tokenHash: randomUUID(), expiresAt },
      });
    const expired = await token(days(2));
    const valid = await token(days(-2));
    const worker = startWorker();
    expect(await worker.dispatcher.purgeExpiredRecords()).toEqual({
      jobs: 1,
      refreshTokens: 1,
      workflowExecutions: 0,
    });
    const left = await ownerDb.backgroundJob.findMany({ select: { id: true } });
    expect(left.map(({ id }) => id).sort()).toEqual([recent.id, waiting.id].sort());
    const tokens = await ownerDb.refreshToken.findMany({ where: { id: { in: [expired.id, valid.id] } } });
    expect(tokens.map(({ id }) => id)).toEqual([valid.id]);
  });

  test('waiting input survives a key rotation', async () => {
    const integration = await createIntegration();
    const job = await enqueue(integration, { path: '/rotated' });
    const body = { name: 'n', pattern: '0 0 1 1 *', request: { method: 'GET', path: '/' } };
    await api.as(owner).post(`${integration.path}/schedules`, body).expect(201);
    const [key1, key2] = [1, 2].map((n) => Buffer.alloc(32, n));
    const secretBox = createSecretBox({ keys: new Map([[2, key2], [1, key1]]), activeVersion: 2 });
    const only = {
      jobSchedule: ownerDb.jobSchedule,
      backgroundJob: ownerDb.backgroundJob,
      integrationCredential: { findMany: async () => [] },
      webhookEndpoint: { findMany: async () => [] },
      workflowExecution: { findMany: async () => [] },
      workflowStepExecution: { findMany: async () => [] },
    };
    expect(await reencryptSecrets({ ownerDb: only, secretBox })).toBe(2);
    startWorker({ env: { ENCRYPTION_KEYS: `2:${key2.toString('base64')}` } });
    expect((await finished(job.id)).status).toBe('COMPLETED');
    expect(upstream.requests[0].url).toBe('/rotated');
  });
});

describe('metrics', () => {
  test('count each attempt by outcome, and failed jobs once', async () => {
    const metrics = createMetrics();
    const integration = await createIntegration();
    startWorker({ metrics });
    const outcomes = async () => {
      const { values } = await metrics.jobs.get();
      return Object.fromEntries(
        values
          .filter(({ labels }) => labels.queue === QUEUES.executions)
          .map(({ labels, value }) => [labels.outcome, value]),
      );
    };
    await finished((await enqueue(integration)).id);
    await waitFor(async () => (await outcomes()).completed === 1);

    upstream.handler = (_, res) => upstream.json(res, 503, {});
    await finished((await enqueue(integration)).id);
    await waitFor(async () => (await outcomes()).failed === 1);
    expect(await outcomes()).toEqual({ completed: 1, retried: 2, failed: 1, skipped: 0 });
    const text = await metrics.render();
    expect(text).toContain('relayops_job_duration_seconds_count{queue="integration-executions"} 4');
    expect(text).not.toContain(integration.id);
    // BullMQ stores what a processor returns, and that must stay nothing.
    const jobs = await ownerDb.backgroundJob.findMany({ where: { status: 'COMPLETED' } });
    expect((await bullJob(QUEUES.executions, jobs[0].id)).returnvalue).toBeNull();
  });

  test('queue numbers come from Redis', async () => {
    const integration = await createIntegration();
    expect((await apiQueues.workerCounts())[QUEUES.executions]).toBe(0);
    const worker = startWorker();
    const job = await enqueue(integration, { runAt: new Date(Date.now() + 3_600_000).toISOString() });
    await waitFor(() => bullJob(QUEUES.executions, job.id));
    expect((await apiQueues.counts())[QUEUES.executions]).toMatchObject({ delayed: 1, waiting: 0 });
    expect((await apiQueues.workerCounts())[QUEUES.executions]).toBe(1);
    await apiQueues.ping();
    await stopWorker(worker);
  });

  test('without Redis, queue numbers fail quickly instead of hanging', async () => {
    const queues = queuesFor(configOf({ REDIS_URL: DEAD_REDIS }));
    await expect(queues.ping()).rejects.toThrow('Redis is not connected');
    await expect(queues.counts()).rejects.toThrow('Redis is not connected');
    await queues.close();
  });
});

describe('shutdown', () => {
  test('waits for running jobs and starts no new ones', async () => {
    const integration = await createIntegration();
    let release;
    upstream.handler = (_, res) => {
      release = () => upstream.json(res, 200, {});
    };
    const worker = startWorker({ env: { WORKER_EXECUTION_CONCURRENCY: '1' } });
    const first = await enqueue(integration);
    await waitFor(() => release);
    const second = await enqueue(integration);
    await waitFor(() => bullJob(QUEUES.executions, second.id));
    let closed = false;
    const closing = stopWorker(worker).then(() => {
      closed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(closed).toBe(false);
    release();
    await closing;
    expect((await getJob(first.id)).status).toBe('COMPLETED');
    expect(await getJob(second.id)).toMatchObject({ status: 'QUEUED', attempts: 0 });
  });

  const entryPoint = fileURLToPath(new URL('../worker.js', import.meta.url));
  function spawnWorker(env) {
    const child = spawn(process.execPath, [entryPoint], {
      cwd: tmpdir(),
      env: { PATH: process.env.PATH, ...jobsEnv, ...env },
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    return { child, exit: once(child, 'exit'), output: () => output };
  }

  test.each([
    ['with Redis', {}, 'Redis connected'],
    ['during a Redis outage', { REDIS_URL: DEAD_REDIS }, 'Redis connection failed'],
  ])('the worker process runs without the API and stops cleanly on SIGTERM %s', async (_, env, line) => {
    const { child, exit, output } = spawnWorker(env);
    try {
      await waitFor(() => output().includes('Worker started') && output().includes(line));
      expect(output()).not.toContain('HTTP server');
      // The worker's only listener serves metrics and health to operators.
      const [, port] = await waitFor(() => /"port":(\d+),"msg":"Metrics server listening"/.exec(output()));
      const live = await fetch(`http://127.0.0.1:${port}/health/live`);
      expect([live.status, await live.json()]).toEqual([200, { data: { status: 'ok' } }]);
      const text = await (await fetch(`http://127.0.0.1:${port}/metrics`)).text();
      expect(text).toContain('relayops_dependency_up{dependency="postgresql"} 1');
      expect(text).toContain('process_resident_memory_bytes');
      child.kill('SIGTERM');
      expect(await exit).toEqual([0, null]);
    } finally {
      child.kill('SIGKILL');
    }
  });

  test.each([
    ['without Redis settings', { REDIS_URL: '' }, /REDIS_URL: Required by the worker/],
    ['with a privileged database user', { DATABASE_URL: JOBS_OWNER_URL }, /Database check failed/],
  ])('the worker refuses to start %s', async (_, env, message) => {
    const { exit, output } = spawnWorker(env);
    expect((await exit)[0]).toBe(1);
    expect(output()).toMatch(message);
  });
});
