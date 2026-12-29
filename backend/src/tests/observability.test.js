import { once } from 'node:events';
import { createServer } from 'node:http';
import { Router } from 'express';
import request from 'supertest';
import { createLogger } from '../config/logger.js';
import { collectDependencies, collectPlatform, collectPool } from '../observability/collectors.js';
import { createDependencies, createReadiness } from '../observability/dependencies.js';
import { createDetails } from '../observability/details.js';
import { createMetrics } from '../observability/metrics.js';
import { createOpsServer } from '../observability/ops-server.js';
import { createProbe } from '../observability/probe.js';
import { AppError } from '../utils/app-error.js';
import { createTestApp } from './helpers/test-app.js';
import { waitFor } from './helpers/wait-for.js';

// Nothing here needs PostgreSQL or Redis.
const quiet = createLogger({ level: 'silent' });
const TOKEN = 'a-token-for-the-scraper';

/** The value of one series, or undefined if it does not exist. */
async function valueOf(metrics, name, labels = {}) {
  const [metric] = (await metrics.registry.getMetricsAsJSON()).filter((entry) => entry.name === name);
  return metric?.values.find(
    (entry) =>
      (entry.metricName ?? name) === name &&
      Object.keys(entry.labels).length === Object.keys(labels).length &&
      Object.entries(labels).every(([key, value]) => entry.labels[key] === value),
  )?.value;
}

describe('registry', () => {
  test('can be built repeatedly without duplicate registrations or shared state', async () => {
    const [first, second] = [createMetrics(), createMetrics()];
    first.jobs.inc({ queue: 'scheduled-tasks', outcome: 'failed' });
    const labels = { queue: 'scheduled-tasks', outcome: 'failed' };
    expect(await valueOf(first, 'relayops_jobs_processed_total', labels)).toBe(1);
    expect(await valueOf(second, 'relayops_jobs_processed_total', labels)).toBe(0);
  });

  test('includes process metrics on request', async () => {
    const text = await createMetrics({ processMetrics: true }).render();
    for (const name of [
      'process_cpu_seconds_total',
      'process_resident_memory_bytes',
      'process_start_time_seconds',
      'nodejs_eventloop_lag_p99_seconds',
      'nodejs_heap_size_used_bytes',
    ]) {
      expect(text).toContain(`\n${name} `);
    }
  });

  test('has no label that could hold an identifier', async () => {
    const metrics = await createMetrics().registry.getMetricsAsArray();
    const labels = new Set(metrics.flatMap(({ labelNames }) => labelNames));
    // Extend this only with labels whose values form a small, fixed set.
    expect([...labels].sort()).toEqual(
      ['code', 'connector', 'dependency', 'method', 'outcome', 'queue', 'route', 'state', 'status', 'trigger', 'type'],
    );
  });

  test('claims nothing about gauges that were never measured', async () => {
    const text = await createMetrics().render();
    expect(text).not.toMatch(/^relayops_(jobs_unpublished|db_pool|dependency|queue_|workflow_executions_unfinished)/m);
  });
});

describe('HTTP metrics', () => {
  function probeRouter() {
    const items = Router();
    items.get('/:itemId', (req, res) => res.json({ data: 1 }));
    items.get('/:itemId/conflict', () => {
      throw new AppError(409, 'CONFLICT', 'Already exists');
    });
    items.get('/:itemId/crash', async () => {
      throw new Error('boom');
    });
    items.get('/:itemId/slow', () => {});
    return Router().use('/items', items);
  }
  const setup = () => {
    const metrics = createMetrics();
    const { app } = createTestApp({ apiRouter: probeRouter(), metrics });
    const count = (route, status, method = 'GET') =>
      valueOf(metrics, 'relayops_http_requests_total', { method, route, status });
    return { app, metrics, count };
  };

  test('groups requests by route template, also when a handler fails', async () => {
    const { app, metrics, count } = setup();
    await request(app).get('/api/v1/items/11111').expect(200);
    await request(app).get('/api/v1/items/22222?token=hunter2').expect(200);
    await request(app).get('/api/v1/items/33333/conflict').expect(409);
    await request(app).get('/api/v1/items/44444/crash').expect(500);
    expect(await count('/api/v1/items/:itemId', '200')).toBe(2);
    expect(await count('/api/v1/items/:itemId/conflict', '409')).toBe(1);
    expect(await count('/api/v1/items/:itemId/crash', '500')).toBe(1);
    expect(await valueOf(metrics, 'relayops_http_errors_total', { code: 'CONFLICT' })).toBe(1);
    expect(await valueOf(metrics, 'relayops_http_errors_total', { code: 'INTERNAL_ERROR' })).toBe(1);
    expect(await metrics.render()).not.toMatch(/11111|22222|33333|44444|hunter2/);
  });

  test('measures durations', async () => {
    const { app, metrics } = setup();
    await request(app).get('/api/v1/items/1').expect(200);
    const text = await metrics.render();
    const labels = 'method="GET",route="/api/v1/items/:itemId"';
    expect(text).toContain(`relayops_http_request_duration_seconds_count{${labels}} 1`);
    expect(text).toContain(`relayops_http_request_duration_seconds_bucket{le="+Inf",${labels}} 1`);
    const [, sum] = /duration_seconds_sum\{[^}]*\} (\S+)/.exec(text);
    expect(Number(sum)).toBeGreaterThan(0);
    expect(Number(sum)).toBeLessThan(5);
  });

  test('callers cannot create label values', async () => {
    const { app, metrics, count } = setup();
    await request(app).get('/API/V1/Items/1').expect(200);
    await request(app).get('/api/v1/made-up-1').expect(404);
    await request(app).get('/made-up-2').expect(404);
    await request(app).purge('/api/v1/items/1').expect(404);
    expect(await count('/api/v1/items/:itemId', '200')).toBe(1);
    expect(await count('none', '404')).toBe(2);
    expect(await count('none', '404', 'OTHER')).toBe(1);
    expect(await metrics.render()).not.toMatch(/made-up|Items|PURGE/);
  });

  test('counts a request that the client gave up on, once', async () => {
    const { app, count } = setup();
    // supertest never closes a server whose request was aborted.
    const server = createServer(app).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}/api/v1/items/1/slow`;
    await expect(fetch(url, { signal: AbortSignal.timeout(100) })).rejects.toThrow();
    await waitFor(() => count('/api/v1/items/:itemId/slow', 'aborted'));
    expect(await count('/api/v1/items/:itemId/slow', 'aborted')).toBe(1);
    server.close();
    server.closeAllConnections();
  });

  test('leaves out health probes, and the public port has no /metrics', async () => {
    const { app, metrics } = setup();
    await request(app).get('/health/live').expect(200);
    expect(await metrics.render()).not.toContain('relayops_http_requests_total{');
    await request(app).get('/metrics').expect(404);
    await request(app).get('/api/v1/metrics').expect(404);
  });
});

describe('probe', () => {
  test('shares one run and its result between callers', async () => {
    let runs = 0;
    const probe = createProbe(async () => (runs += 1), { ttlMs: 50 });
    const results = await Promise.all([probe(), probe(), probe()]);
    expect(results).toEqual([1, 1, 1].map((value) => ({ ok: true, value })));
    await new Promise((resolve) => setTimeout(resolve, 70));
    expect((await probe()).value).toBe(2);
  });

  test('does not wait for a check that hangs, start it again, or stay stuck on it', async () => {
    let runs = 0;
    const read = () => ((runs += 1) === 1 ? new Promise(() => {}) : Promise.resolve('back'));
    const probe = createProbe(read, { timeoutMs: 20, abandonMs: 100 });
    expect((await probe()).ok).toBe(false);
    expect((await probe()).ok).toBe(false);
    expect(runs).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await probe()).toEqual({ ok: true, value: 'back' });
  });
});

const up = { $queryRaw: async () => [{ '?column?': 1 }] };
const down = {
  async $queryRaw() {
    throw new Error('connect ECONNREFUSED 10.1.2.3:5432');
  },
};

describe('health', () => {
  test('live does not depend on anything', async () => {
    const { app } = createTestApp({ prisma: down });
    for (const path of ['/health', '/health/live']) {
      const res = await request(app).get(path).expect(200);
      expect(res.body.data.status).toBe('ok');
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });

  test('ready follows PostgreSQL and names no reason', async () => {
    const res = await request(createTestApp({ prisma: up }).app).get('/health/ready').expect(200);
    expect(res.body).toEqual({ data: { status: 'ready' } });
    const { app, logs } = createTestApp({ prisma: down });
    const failed = await request(app).get('/health/ready').expect(503);
    expect(failed.body.error.code).toBe('NOT_READY');
    expect(failed.text).not.toMatch(/10\.1\.2\.3|postgres|database/i);
    await request(app).get('/health/ready').expect(503);
    // The reason is logged once, however often probes ask.
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ dependency: 'postgresql', msg: 'Dependency is unavailable' });
  });

  test('the API stays ready without Redis, a worker does not', async () => {
    const queues = {
      async ping() {
        throw new Error('Redis is not connected');
      },
    };
    await request(createTestApp({ prisma: up, queues }).app).get('/health/ready').expect(200);
    const dependencies = createDependencies({ prisma: up, queues, logger: quiet });
    const worker = createReadiness({ dependencies, required: ['postgresql', 'redis'] });
    expect(await worker.isReady()).toBe(false);
  });

  test('a process that shuts down is no longer ready', async () => {
    const dependencies = createDependencies({ prisma: up, logger: quiet });
    const readiness = createReadiness({ dependencies, required: ['postgresql'] });
    expect(await readiness.isReady()).toBe(true);
    readiness.drain();
    expect(await readiness.isReady()).toBe(false);
  });
});

describe('health details', () => {
  const path = '/health/details';
  const auth = { authorization: `Bearer ${TOKEN}` };
  const env = { METRICS_TOKEN: TOKEN };
  const facts = async () => ({ version: 'v1' });

  test('exist only with a token, and need it', async () => {
    await request(createTestApp({ prisma: up, details: facts }).app).get(path).expect(404);
    const { app } = createTestApp({ prisma: up, details: facts, env });
    await request(app).get(path).expect(401);
    const wrong = await request(app).get(path).set({ authorization: 'Bearer wrong' }).expect(401);
    expect(wrong.text).not.toContain('v1');
    expect((await request(app).get(path).set(auth).expect(200)).body.data.version).toBe('v1');
  });

  test('show which client address the proxy setting leads to', async () => {
    const addressWith = async (hops) => {
      const { app } = createTestApp({ prisma: up, details: facts, env: { ...env, TRUST_PROXY_HOPS: hops } });
      const forwarded = { 'x-forwarded-for': '203.0.113.7, 198.51.100.1' };
      return (await request(app).get(path).set({ ...auth, ...forwarded })).body.data.clientAddress;
    };
    expect(await addressWith('0')).toMatch(/127\.0\.0\.1$/);
    expect(await addressWith('1')).toBe('198.51.100.1');
    expect(await addressWith('2')).toBe('203.0.113.7');
  });

  test('report dependencies, workers and metrics, and survive failures', async () => {
    const dependencies = { postgresql: async () => true, redis: async () => false };
    const base = { version: 'v1', dependencies, ops: { server: { listening: true } }, metricsEnabled: true };
    const healthy = createDetails({ ...base, queues: { workerCounts: async () => ({ a: 1 }) } });
    expect(await healthy()).toEqual({
      version: 'v1',
      dependencies: { postgresql: true, redis: false },
      workers: { a: 1 },
      metrics: 'available',
    });
    const broken = createDetails({
      ...base,
      ops: { server: { listening: false } },
      queues: { workerCounts: () => Promise.reject(new Error('down')) },
    });
    expect(await broken()).toMatchObject({ workers: null, metrics: 'unavailable' });
    expect(await createDetails({ ...base, queues: null, metricsEnabled: false })()).toMatchObject({
      workers: null,
      metrics: 'disabled',
    });
  });
});

describe('metrics server', () => {
  const servers = [];
  async function start(options = {}) {
    const metrics = createMetrics();
    const readiness = { isReady: async () => true };
    const ops = createOpsServer({ metrics, readiness, logger: quiet, ...options });
    servers.push(ops);
    ops.start({ host: '127.0.0.1', port: 0 });
    await once(ops.server, 'listening');
    return { url: `http://127.0.0.1:${ops.server.address().port}`, ops };
  }
  const get = async (url, headers) => {
    const res = await fetch(url, { headers });
    return { status: res.status, type: res.headers.get('content-type'), text: await res.text() };
  };
  afterEach(() => Promise.all(servers.splice(0).map((ops) => ops.close())));

  test('serves the exposition format', async () => {
    const { url } = await start();
    const res = await get(`${url}/metrics`);
    expect(res.status).toBe(200);
    expect(res.type).toBe('text/plain; version=0.0.4; charset=utf-8');
    expect(res.text).toContain('# TYPE relayops_jobs_processed_total counter');
  });

  test('with a token, refuses everyone else but still answers health probes', async () => {
    const { url } = await start({ token: TOKEN });
    for (const authorization of [undefined, 'Bearer wrong', TOKEN, `Bearer ${TOKEN}x`]) {
      const res = await get(`${url}/metrics`, authorization && { authorization });
      expect(res.status).toBe(401);
      expect(res.text).not.toContain('relayops_');
    }
    expect((await get(`${url}/metrics`, { authorization: `Bearer ${TOKEN}` })).status).toBe(200);
    expect((await get(`${url}/health/live`)).status).toBe(200);
    expect((await get(`${url}/health/ready`)).status).toBe(200);
  });

  test('reports a process that is not ready, and hides errors', async () => {
    const { url } = await start({ readiness: { isReady: async () => false } });
    expect(await get(`${url}/health/ready`)).toMatchObject({ status: 503, text: '{"data":{"status":"not_ready"}}' });
    expect((await get(`${url}/anything`)).status).toBe(404);
    expect((await fetch(`${url}/metrics`, { method: 'POST' })).status).toBe(404);
    const broken = createMetrics();
    broken.onScrape(() => Promise.reject(new Error('hunter2')));
    const res = await get(`${(await start({ metrics: broken })).url}/metrics`);
    expect(res).toMatchObject({ status: 500, text: '{"data":{"status":"error"}}' });
  });

  test('a port that is taken does not stop the process', async () => {
    const { ops } = await start();
    const logs = [];
    const logger = createLogger({ destination: { write: (line) => logs.push(JSON.parse(line)) } });
    const second = createOpsServer({ metrics: createMetrics(), readiness: {}, logger });
    second.start({ host: '127.0.0.1', port: ops.server.address().port });
    await waitFor(() => logs.length > 0);
    expect(logs[0]).toMatchObject({ level: 50, err: { code: 'EADDRINUSE' } });
    await second.close();
  });
});

describe('collectors', () => {
  const row = { queued: 1, running: 2, waiting: 3, unpublished_jobs: 4, oldest_unpublished_seconds: 5.5 };

  test('report the state of queues, workflows, dependencies and the pool', async () => {
    const metrics = createMetrics();
    const prisma = { $queryRaw: async () => [row] };
    const queues = {
      ping: async () => {},
      counts: async () => ({ 'workflow-executions': { waiting: 7, active: 1 } }),
      workerCounts: async () => ({ 'workflow-executions': 0 }),
    };
    collectPlatform(metrics, { prisma, queues, logger: quiet });
    collectDependencies(metrics, createDependencies({ prisma, queues, logger: quiet }));
    collectPool(metrics, { totalCount: 5, idleCount: 2, waitingCount: 1, options: { max: 10 } });
    const text = await metrics.render();
    for (const line of [
      'relayops_queue_jobs{queue="workflow-executions",state="waiting"} 7',
      'relayops_queue_workers{queue="workflow-executions"} 0',
      'relayops_workflow_executions_unfinished{status="WAITING"} 3',
      'relayops_jobs_unpublished 4',
      'relayops_jobs_unpublished_oldest_age_seconds 5.5',
      'relayops_dependency_up{dependency="postgresql"} 1',
      'relayops_dependency_up{dependency="redis"} 1',
      'relayops_db_pool_connections{state="busy"} 3',
      'relayops_db_pool_waiting 1',
    ]) {
      expect(text).toContain(`\n${line}\n`);
    }
  });

  test('during an outage the scrape works, and old values are not repeated', async () => {
    const metrics = createMetrics();
    let isDown = false;
    const answer = (value) => async () => {
      if (isDown) throw new Error('connect ECONNREFUSED redis://:hunter2@10.1.2.3');
      return value;
    };
    const prisma = { $queryRaw: answer([row]) };
    const queues = { ping: answer(), counts: answer({ q: { waiting: 7 } }), workerCounts: answer({ q: 1 }) };
    const now = Date.now();
    const clock = Date.now;
    collectPlatform(metrics, { prisma, queues, logger: quiet });
    collectDependencies(metrics, createDependencies({ prisma, queues, logger: quiet }));
    try {
      expect(await metrics.render()).toContain('relayops_queue_jobs{queue="q",state="waiting"} 7');
      isDown = true;
      Date.now = () => now + 60_000;
      const text = await metrics.render();
      expect(text).not.toMatch(/^relayops_(queue_|jobs_unpublished|workflow_executions_unfinished)/m);
      expect(text).toContain('relayops_dependency_up{dependency="redis"} 0');
      expect(text).toContain('relayops_dependency_up{dependency="postgresql"} 0');
      expect(text).not.toMatch(/hunter2|10\.1\.2\.3/);
    } finally {
      Date.now = clock;
    }
  });
});
