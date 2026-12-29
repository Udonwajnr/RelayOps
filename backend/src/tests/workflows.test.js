import { createHmac, randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import request from 'supertest';
import { loadConfig } from '../config/env.js';
import { createLogger } from '../config/logger.js';
import { withOrganization } from '../database/access-context.js';
import { createPrismaClient } from '../database/client.js';
import { reencryptSecrets } from '../database/reencrypt-secrets.js';
import { defaultConnectors } from '../modules/connectors/index.js';
import { createJobRunner } from '../modules/jobs/job-runner.js';
import { createWorkflowEngine } from '../modules/workflows/workflow-engine.js';
import { createMetrics } from '../observability/metrics.js';
import { QUEUES } from '../queues/queue-config.js';
import { createServices } from '../services.js';
import { createSecretBox } from '../utils/secret-box.js';
import { createWorkerRuntime } from '../workers/worker-runtime.js';
import { createApi } from './helpers/api.js';
import { createLocalHttpClient, startMockServer } from './helpers/mock-server.js';
import { createTestApp } from './helpers/test-app.js';
import { WORKFLOWS_OWNER_URL, workflowsEnv } from './helpers/test-env.js';
import { waitFor } from './helpers/wait-for.js';

const CREDENTIAL = 'sk_live_very-secret-value';
const prisma = createPrismaClient(workflowsEnv.DATABASE_URL);
const ownerDb = createPrismaClient(WORKFLOWS_OWNER_URL);
const redis = new Redis(workflowsEnv.REDIS_URL);
const config = loadConfig(workflowsEnv);
const httpClient = createLocalHttpClient();
const secretBox = createSecretBox(config.encryption);
const logs = [];
const apiMetrics = createMetrics();
const logger = createLogger({ destination: { write: (line) => logs.push(line) } });

let upstream;
let app;
let api;
let owner;
let member;
let organization;
let integration;
let org;
const running = new Set();

function startWorker(metrics) {
  const options = { config, logger, prisma, connectors: defaultConnectors, httpClient, metrics };
  const runtime = createWorkerRuntime(options);
  runtime.start();
  running.add(runtime);
  return runtime;
}

beforeAll(async () => {
  upstream = await startMockServer();
  ({ app } = createTestApp({ prisma, httpClient, env: workflowsEnv, metrics: apiMetrics }));
  api = createApi(app);
  owner = await api.registerUser('owner');
  organization = await api.createOrganization(owner);
  member = await api.addMember(organization, owner, 'MEMBER');
  org = `organizationId=${organization.id}`;
  const body = { connector: 'rest', name: 'crm', config: { baseUrl: `${upstream.url}/api` } };
  const path = `/organizations/${organization.id}/integrations`;
  integration = (await api.as(owner).post(path, body).expect(201)).body.data;
  const credentials = { type: 'BEARER', token: CREDENTIAL };
  await api.as(owner).put(`${path}/${integration.id}/credentials`, credentials).expect(200);
});
beforeEach(() => {
  upstream.reset();
  logs.length = 0;
});
afterEach(async () => {
  await Promise.all([...running].map((runtime) => runtime.close()));
  running.clear();
  await ownerDb.backgroundJob.deleteMany();
  await ownerDb.workflow.deleteMany();
  const keys = await redis.keys(`${workflowsEnv.QUEUE_PREFIX}:*`);
  if (keys.length > 0) await redis.del(keys);
});
afterAll(async () => {
  redis.disconnect();
  await Promise.all([prisma.$disconnect(), ownerDb.$disconnect(), upstream.close()]);
});

const define = (steps, rest = {}) => ({
  schemaVersion: 1,
  trigger: { type: 'manual' },
  steps,
  ...rest,
});
const transform = (id, output = 1, rest = {}) => ({ id, type: 'transform', output, ...rest });
const http = (id, input = {}, rest = {}) => ({
  id,
  type: 'http',
  integrationId: integration.id,
  request: { method: 'GET', path: '/items', ...input },
  ...rest,
});

const call = (method, path, body, user = owner) => {
  const separator = path.includes('?') ? '&' : '?';
  return api.as(user)[method](`${path}${separator}${org}`, body);
};
const create = async (definition, name = 'Flow') =>
  (await call('post', '/workflows', { name, definition }).expect(201)).body.data;
async function activate(definition) {
  const { id } = await create(definition);
  await call('post', `/workflows/${id}/publish`).expect(200);
  return (await call('post', `/workflows/${id}/activate`).expect(200)).body.data;
}
const execute = async ({ id }, input) =>
  (await call('post', `/workflows/${id}/execute`, { input }).expect(202)).body.data;
const getExecution = async (id, user) =>
  (await call('get', `/workflow-executions/${id}`, undefined, user).expect(200)).body.data;
const DONE = ['SUCCEEDED', 'FAILED', 'CANCELLED'];
const finished = (id) =>
  waitFor(async () => {
    const execution = await getExecution(id);
    return DONE.includes(execution.status) && execution;
  });
async function runToEnd(definition, input) {
  const workflow = await activate(definition);
  return finished((await execute(workflow, input)).id);
}
const stepOf = (execution, id) => execution.steps.find((step) => step.id === id);

/**
 * Runs an execution's jobs one by one without Redis, so that a test can stop
 * between them. `engineOptions` can replace parts of the engine.
 */
function createDriver(engineOptions = {}) {
  const services = createServices({
    config,
    logger,
    prisma,
    connectors: defaultConnectors,
    httpClient,
  });
  const metrics = createMetrics();
  const engine = createWorkflowEngine({
    prisma,
    secretBox,
    logger,
    metrics,
    ...services,
    ...engineOptions,
  });
  const handlers = { 'workflow.run': { run: engine.run, onFailed: engine.fail } };
  const runner = createJobRunner({ prisma, secretBox, logger, handlers });
  const pending = (workflowExecutionId) =>
    ownerDb.backgroundJob.findFirst({
      where: { workflowExecutionId, status: { in: ['QUEUED', 'ACTIVE'] } },
      orderBy: { id: 'desc' },
    });
  return {
    services,
    metrics,
    async next(executionId) {
      const job = await pending(executionId);
      return job && runner.run({ organizationId: job.organizationId, jobId: job.id });
    },
    run: (job) => runner.run({ organizationId: job.organizationId, jobId: job.id }),
    pending,
  };
}

describe('management', () => {
  test('create, read, list, update, duplicate and delete', async () => {
    const definition = define([transform('a', { hello: '{{trigger.body.name ?? "you"}}' })]);
    const workflow = await create(definition, 'Welcome');
    expect(workflow).toMatchObject({
      name: 'Welcome',
      status: 'INACTIVE',
      revision: 1,
      publishedVersion: null,
      hasUnpublishedChanges: true,
      createdById: owner.id,
    });
    const path = `/workflows/${workflow.id}`;
    expect((await call('get', path).expect(200)).body.data).toEqual(workflow);

    const changes = { revision: 1, name: 'Renamed', description: 'Two\nlines' };
    const updated = (await call('patch', path, changes).expect(200)).body.data;
    expect(updated).toMatchObject({ name: 'Renamed', revision: 2, definition: workflow.definition });
    // Someone who still has revision 1 must not overwrite it.
    const stale = await call('patch', path, changes).expect(409);
    expect(stale.body.error.code).toBe('REVISION_CONFLICT');
    await call('patch', path, { name: 'No revision' }).expect(400);
    await call('patch', path, { revision: 2 }).expect(400);

    const copy = (await call('post', `${path}/duplicate`).expect(201)).body.data;
    expect(copy).toMatchObject({ name: 'Renamed (copy)', status: 'INACTIVE', publishedVersion: null });
    expect(copy.definition).toEqual(workflow.definition);

    const list = (await call('get', '/workflows?limit=1').expect(200)).body;
    expect(list.data).toHaveLength(1);
    expect(list.data[0]).not.toHaveProperty('definition');
    const rest = (await call('get', `/workflows?cursor=${list.meta.nextCursor}`).expect(200)).body;
    expect([...list.data, ...rest.data].map(({ id }) => id)).toEqual([workflow.id, copy.id]);

    await call('delete', path).expect(204);
    await call('get', path).expect(404);
    await call('delete', path).expect(404);
    expect((await call('get', '/workflows').expect(200)).body.data).toHaveLength(1);
  });

  test('a workflow can start empty, but an invalid definition is refused with its location', async () => {
    const empty = (await call('post', '/workflows', { name: 'x' }).expect(201)).body.data;
    expect(empty.definition.steps).toEqual([]);
    const publish = await call('post', `/workflows/${empty.id}/publish`).expect(409);
    expect(publish.body.error.code).toBe('WORKFLOW_INVALID');
    const definition = define([transform('a', '{{steps.later.output}}')]);
    const res = await call('post', '/workflows', { name: 'x', definition }).expect(400);
    expect(res.body.error.details[0]).toMatchObject({ in: 'body', field: 'definition.steps.0.output' });
  });

  test('publishing checks that integrations and webhooks exist in this organization', async () => {
    const stranger = await api.registerUser('stranger');
    const theirs = await api.createOrganization(stranger);
    const body = { connector: 'rest', name: 'x', config: { baseUrl: 'https://api.example.com' } };
    const foreign = await api
      .as(stranger)
      .post(`/organizations/${theirs.id}/integrations`, body)
      .expect(201);
    const steps = [{ ...http('a'), integrationId: foreign.body.data.id }];
    const trigger = { type: 'webhook', webhookId: randomUUID() };
    const { id } = await create(define(steps, { trigger }));
    const res = await call('post', `/workflows/${id}/publish`).expect(409);
    expect(res.body.error.details.map(({ field }) => field)).toEqual([
      'steps.0.integrationId',
      'trigger.webhookId',
    ]);
  });

  test('activation needs a published version, and execution an active workflow', async () => {
    const { id } = await create(define([transform('a')]));
    const early = await call('post', `/workflows/${id}/activate`).expect(409);
    expect(early.body.error.code).toBe('WORKFLOW_NOT_PUBLISHED');
    await call('post', `/workflows/${id}/publish`, { revision: 1 }).expect(200);
    const inactive = await call('post', `/workflows/${id}/execute`).expect(409);
    expect(inactive.body.error.code).toBe('WORKFLOW_INACTIVE');
    await call('post', `/workflows/${id}/activate`).expect(200);
    await call('post', `/workflows/${id}/execute`).expect(202);
    await call('post', `/workflows/${id}/deactivate`).expect(200);
    await call('post', `/workflows/${id}/execute`).expect(409);
  });
});

describe('access', () => {
  test('other organizations see nothing and can do nothing', async () => {
    const workflow = await activate(define([transform('a')]));
    const execution = await execute(workflow);
    const stranger = await api.registerUser('stranger');
    const theirs = await api.createOrganization(stranger);
    const as = api.as(stranger);
    const paths = [
      ['get', `/workflows/${workflow.id}`],
      ['patch', `/workflows/${workflow.id}`, { revision: 1, name: 'x' }],
      ['delete', `/workflows/${workflow.id}`],
      ...['duplicate', 'publish', 'activate', 'deactivate', 'execute'].map((action) => [
        'post',
        `/workflows/${workflow.id}/${action}`,
      ]),
      ['get', `/workflows/${workflow.id}/executions`],
      ['get', `/workflow-executions/${execution.id}`],
      ['post', `/workflow-executions/${execution.id}/cancel`],
    ];
    // With our organization they are not a member; with theirs the row is not found.
    for (const organizationId of [organization.id, theirs.id]) {
      for (const [method, path, body] of paths) {
        const res = await as[method](`${path}?organizationId=${organizationId}`, body);
        expect([method, path, res.status]).toEqual([method, path, 404]);
      }
    }
    await as.get(`/workflows?${org}`).expect(404);
    const list = await as.get(`/workflows?organizationId=${theirs.id}`).expect(200);
    expect(list.body.data).toEqual([]);
    expect((await call('get', `/workflows/${workflow.id}`)).body.data.status).toBe('ACTIVE');
    await api.as().get(`/workflows?${org}`).expect(401);
    await api.as(owner).get('/workflows').expect(400);
  });

  test('members may look at workflows, but not act or see processed data', async () => {
    const workflow = await activate(define([transform('a', '{{trigger.body.email}}')]));
    const { id } = await execute(workflow, { email: 'customer@example.com' });
    startWorker();
    await finished(id);
    const seen = await getExecution(id, member);
    expect(seen).toMatchObject({ status: 'SUCCEEDED', steps: [{ id: 'a', status: 'SUCCEEDED' }] });
    expect(JSON.stringify(seen)).not.toMatch(/customer@example.com|"output"|"input"/);
    await call('get', `/workflows/${workflow.id}`, undefined, member).expect(200);
    await call('get', `/workflows/${workflow.id}/executions`, undefined, member).expect(200);
    for (const [method, path, body] of [
      ['post', '/workflows', { name: 'x' }],
      ['patch', `/workflows/${workflow.id}`, { revision: 1, name: 'x' }],
      ['delete', `/workflows/${workflow.id}`],
      ...['duplicate', 'publish', 'activate', 'deactivate', 'execute'].map((action) => [
        'post',
        `/workflows/${workflow.id}/${action}`,
      ]),
      ['post', `/workflow-executions/${id}/cancel`],
    ]) {
      await call(method, path, body, member).expect(403);
    }
  });
});

describe('versions', () => {
  test('a running execution keeps its version while the workflow is edited and published again', async () => {
    const version = (n) => define([transform('a', n), { id: 'w', type: 'delay', seconds: 1 }, transform('b', n)]);
    const workflow = await activate(version(1));
    const path = `/workflows/${workflow.id}`;
    const first = await execute(workflow);
    const driver = createDriver();
    await driver.next(first.id);
    expect((await getExecution(first.id)).status).toBe('WAITING');

    await call('patch', path, { revision: 1, definition: version(2) }).expect(200);
    // Editing alone changes nothing for new executions either.
    const second = await execute(workflow);
    const published = (await call('post', `${path}/publish`).expect(200)).body.data;
    expect(published).toMatchObject({ publishedVersion: 2, hasUnpublishedChanges: false, status: 'ACTIVE' });
    const third = await execute(workflow);
    expect([first, second, third].map((execution) => execution.version)).toEqual([1, 1, 2]);

    startWorker();
    expect(stepOf(await finished(first.id), 'b').output).toBe(1);
    expect(stepOf(await finished(third.id), 'b').output).toBe(2);
  });

  test('publishing an unchanged draft creates no version', async () => {
    const { id } = await activate(define([transform('a')]));
    const again = (await call('post', `/workflows/${id}/publish`).expect(200)).body.data;
    expect(again.publishedVersion).toBe(1);
    expect(await ownerDb.workflowVersion.count({ where: { workflowId: id } })).toBe(1);
  });

  test('the database refuses to change or delete a version', async () => {
    const { id } = await activate(define([transform('a')]));
    const inOrg = (work) => withOrganization(prisma, organization.id, work);
    const where = { workflowId: id };
    await expect(inOrg((tx) => tx.workflowVersion.updateMany({ where, data: { version: 9 } }))).rejects.toThrow(
      /permission denied/,
    );
    await expect(inOrg((tx) => tx.workflowVersion.deleteMany({ where }))).rejects.toThrow(/permission denied/);
  });
});

describe('execution', () => {
  test('data flows from the trigger through requests, conditions and mappings', async () => {
    upstream.handler = (req, res) => {
      const created = { id: 'c/42', access_token: 'returned-by-service' };
      upstream.json(res, 200, req.method === 'POST' ? created : { plan: 'gold', echoed: CREDENTIAL });
    };
    const definition = define([
      http('create_customer', {
        method: 'POST',
        path: '/customers',
        headers: { 'X-Source': 'run-{{execution.id}}' },
        body: { email: '{{trigger.body.email}}', tags: ['new', '{{trigger.body.tag ?? "none"}}'] },
      }),
      http('get_plan', {
        path: '/customers/{{steps.create_customer.output.id}}/plan',
        query: { limit: '{{trigger.body.limit}}' },
      }),
      {
        id: 'is_gold',
        type: 'condition',
        rules: [{ left: '{{steps.get_plan.output.plan}}', operator: 'equals', right: 'gold' }],
        then: [transform('gold', { mail: '{{trigger.body.email}}', token: '{{steps.create_customer.output.access_token}}' })],
        else: [transform('other', 1), http('never')],
      },
      transform('summary', '{{steps.gold.output.mail}} / {{steps.other.output ?? "skipped"}}'),
    ]);
    const input = { email: 'ada@example.com', limit: 5 };
    startWorker();
    const execution = await runToEnd(definition, input);

    expect(execution).toMatchObject({ status: 'SUCCEEDED', trigger: 'MANUAL', error: null });
    expect(execution.input).toEqual({ type: 'manual', body: input });
    expect(execution.steps.map(({ id, status }) => [id, status])).toEqual([
      ['create_customer', 'SUCCEEDED'],
      ['get_plan', 'SUCCEEDED'],
      ['is_gold', 'SUCCEEDED'],
      ['gold', 'SUCCEEDED'],
      ['other', 'SKIPPED'],
      ['never', 'SKIPPED'],
      ['summary', 'SUCCEEDED'],
    ]);
    expect(stepOf(execution, 'summary').output).toBe('ada@example.com / skipped');

    const [post, get] = upstream.requests;
    expect(upstream.requests).toHaveLength(2);
    expect(JSON.parse(post.body)).toEqual({ email: 'ada@example.com', tags: ['new', 'none'] });
    expect(post.headers).toMatchObject({
      authorization: `Bearer ${CREDENTIAL}`,
      'x-source': `run-${execution.id}`,
    });
    // A value cannot add a path segment.
    expect(get.url).toBe('/api/customers/c%2F42/plan?limit=5');

    // The credential appears nowhere, and secret-looking values are hidden.
    const history = await ownerDb.integrationExecution.findMany({ where: { trigger: 'WORKFLOW' } });
    expect(history.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify([execution, history, logs])).not.toContain(CREDENTIAL);
    expect(JSON.stringify([execution, logs])).not.toContain('returned-by-service');
    expect(logs.join('')).not.toContain('ada@example.com');
    const rows = await ownerDb.workflowStepExecution.findMany({ where: { executionId: execution.id } });
    expect(JSON.stringify(rows)).not.toContain('ada@example.com');
  });

  test('the false path runs when the condition is not met', async () => {
    const check = {
      id: 'check',
      type: 'condition',
      rules: [{ left: '{{trigger.body.total}}', operator: 'greater_than', right: 100 }],
      then: [transform('big')],
      else: [transform('small')],
    };
    startWorker();
    const execution = await runToEnd(define([check]), { total: 50 });
    expect(stepOf(execution, 'check').output).toEqual({ result: false });
    expect(stepOf(execution, 'big').status).toBe('SKIPPED');
    expect(stepOf(execution, 'small').status).toBe('SUCCEEDED');
  });

  test('a missing value stops the execution and names the step', async () => {
    startWorker();
    const execution = await runToEnd(define([transform('a', '{{trigger.body.nope}}'), transform('b')]), {});
    expect(execution).toMatchObject({
      status: 'FAILED',
      error: { code: 'MISSING_VALUE', stepId: 'a', message: expect.stringContaining('trigger.body.nope') },
    });
    expect(execution.steps).toHaveLength(1);
  });

  test('with onError "continue" the next steps can react to the failure', async () => {
    upstream.handler = (_, res) => upstream.json(res, 404, {});
    const check = {
      id: 'failed',
      type: 'condition',
      rules: [{ left: '{{steps.call.status}}', operator: 'equals', right: 'FAILED' }],
      then: [transform('recover', '{{steps.call.output ?? "default"}}')],
    };
    startWorker();
    const execution = await runToEnd(define([http('call', {}, { onError: 'continue' }), check]));
    expect(execution.status).toBe('SUCCEEDED');
    expect(stepOf(execution, 'call')).toMatchObject({ status: 'FAILED', error: { code: 'UPSTREAM_REJECTED' } });
    expect(stepOf(execution, 'recover').output).toBe('default');
  });

  test.each([
    ['..', 'INVALID_REQUEST'],
    ['', 'INVALID_REQUEST'],
    [null, 'INVALID_REQUEST'],
  ])('a path value of %j is refused before anything is sent', async (id, code) => {
    startWorker();
    const definition = define([http('del', { method: 'DELETE', path: '/customers/{{trigger.body.id}}' })]);
    expect(await runToEnd(definition, { id })).toMatchObject({ status: 'FAILED', error: { code } });
    expect(upstream.requests).toHaveLength(0);
  });

  test('a header value cannot add another header', async () => {
    startWorker();
    const definition = define([http('a', { headers: { 'X-Name': '{{trigger.body.name}}' } })]);
    const execution = await runToEnd(definition, { name: 'a\r\nX-Evil: 1' });
    expect(execution.error.code).toBe('INVALID_REQUEST');
    expect(upstream.requests).toHaveLength(0);
  });

  test('SSRF protection applies to workflow requests', async () => {
    // The production client, which refuses this machine's own address.
    const { createHttpClient } = await import('../outbound/http-client.js');
    const { executionService } = createServices({
      config,
      logger,
      prisma,
      connectors: defaultConnectors,
      httpClient: createHttpClient({ allowHttp: true }),
    });
    const workflow = await activate(define([http('a')]));
    const { id } = await execute(workflow);
    await createDriver({ executionService }).next(id);
    expect((await getExecution(id)).error.code).toBe('DESTINATION_BLOCKED');
    expect(upstream.requests).toHaveLength(0);
  });

  test('oversized data is refused', async () => {
    const workflow = await activate(define([http('a')]));
    const deep = JSON.parse(`${'['.repeat(40)}${']'.repeat(40)}`);
    const res = await call('post', `/workflows/${workflow.id}/execute`, { input: deep }).expect(413);
    expect(res.body.error.code).toBe('INPUT_TOO_LARGE');
    upstream.handler = (_, response) => upstream.json(response, 200, { blob: 'x'.repeat(300_000) });
    startWorker();
    const execution = await finished((await execute(workflow)).id);
    expect(execution).toMatchObject({ status: 'FAILED', error: { code: 'DATA_TOO_LARGE' } });
    expect(stepOf(execution, 'a').integrationExecutionId).toBeTruthy();
  });

  test('history lists executions, newest first, and filters them', async () => {
    const workflow = await activate(define([transform('a', '{{trigger.body.x}}')]));
    startWorker();
    const good = await finished((await execute(workflow, { x: 1 })).id);
    const bad = await finished((await execute(workflow, {})).id);
    const list = async (query = '') =>
      (await call('get', `/workflows/${workflow.id}/executions?${query}`).expect(200)).body.data.map(({ id }) => id);
    expect(await list('limit=10')).toEqual([bad.id, good.id]);
    expect(await list('status=FAILED')).toEqual([bad.id]);
    // The history outlives the workflow.
    await call('delete', `/workflows/${workflow.id}`).expect(204);
    expect((await getExecution(good.id)).status).toBe('SUCCEEDED');
  });
});

describe('waiting and time', () => {
  test('a delay holds no worker and continues when it is over', async () => {
    const workflow = await activate(define([{ id: 'w', type: 'delay', seconds: 1 }, transform('a')]));
    const worker = startWorker();
    const startedAt = Date.now();
    const { id } = await execute(workflow);
    const waiting = await waitFor(async () => {
      const execution = await getExecution(id);
      return execution.status === 'WAITING' && execution;
    });
    expect(stepOf(waiting, 'w')).toMatchObject({ status: 'WAITING', resumeAt: expect.any(String) });
    await waitFor(async () => (await worker.queues.counts())[QUEUES.workflows].active === 0);
    expect((await finished(id)).status).toBe('SUCCEEDED');
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(1000);
  });

  test('the maximum duration ends an execution, also while it waits', async () => {
    const definition = define([{ id: 'w', type: 'delay', seconds: 5 }, transform('a')], {
      settings: { maxDurationSeconds: 10 },
    });
    const workflow = await activate(definition);
    const { id } = await execute(workflow);
    const driver = createDriver();
    await driver.next(id);
    await ownerDb.workflowExecution.update({ where: { id }, data: { deadlineAt: new Date() } });
    await driver.next(id);
    const execution = await getExecution(id);
    expect(execution).toMatchObject({ status: 'FAILED', error: { code: 'EXECUTION_TIMEOUT', stepId: 'w' } });
    expect(stepOf(execution, 'w')).toMatchObject({ status: 'FAILED', resumeAt: null });
    expect(await driver.pending(id)).toBeNull();
  });

  test('no further step starts after the maximum duration', async () => {
    const steps = ['a', 'b'].map((id) => http(id, { method: 'POST', path: `/${id}` }));
    const { id } = await execute(await activate(define(steps)));
    const driver = createDriver({ sliceMs: 1 });
    while ((await getExecution(id)).steps.length === 0) await driver.next(id);
    await ownerDb.workflowExecution.update({ where: { id }, data: { deadlineAt: new Date() } });
    while (await driver.next(id));
    const execution = await getExecution(id);
    expect(execution).toMatchObject({ status: 'FAILED', error: { code: 'EXECUTION_TIMEOUT', stepId: 'b' } });
    expect(upstream.requests.map(({ url }) => url)).toEqual(['/api/a']);
  });

  test('a step has its own time limit', async () => {
    upstream.handler = () => {};
    startWorker();
    const execution = await runToEnd(define([http('slow', {}, { timeoutSeconds: 1 })]));
    expect(execution.error).toMatchObject({ code: 'TIMEOUT', stepId: 'slow' });
  });

  test('a long execution continues in further jobs without repeating steps', async () => {
    const steps = ['a', 'b', 'c'].map((id) => http(id, { method: 'POST', path: `/${id}` }));
    const workflow = await activate(define(steps));
    const { id } = await execute(workflow);
    const driver = createDriver({ sliceMs: 1 });
    let jobs = 0;
    while (await driver.next(id)) jobs += 1;
    expect(jobs).toBeGreaterThan(1);
    expect((await getExecution(id)).status).toBe('SUCCEEDED');
    expect(upstream.requests.map(({ url }) => url)).toEqual(['/api/a', '/api/b', '/api/c']);
  });
});

describe('retries and crashes', () => {
  test('a GET is retried as configured, a POST never', async () => {
    upstream.handler = (_, res) => upstream.json(res, 503, {});
    const get = await activate(define([http('a', {}, { retry: { maxAttempts: 2, delaySeconds: 1 } })]));
    const post = await activate(define([http('a', { method: 'POST' })]));
    startWorker();
    const results = await Promise.all([execute(get), execute(post)]);
    const [failedGet, failedPost] = await Promise.all(results.map(({ id }) => finished(id)));
    expect(stepOf(failedGet, 'a')).toMatchObject({ status: 'FAILED', attempts: 2 });
    expect(stepOf(failedPost, 'a')).toMatchObject({ status: 'FAILED', attempts: 1 });
    const count = (method) => upstream.requests.filter((req) => req.method === method).length;
    expect([count('GET'), count('POST')]).toEqual([2, 1]);
  });

  test('a GET that recovers lets the execution succeed', async () => {
    upstream.handler = (_, res) =>
      upstream.json(res, upstream.requests.length === 1 ? 500 : 200, { ok: true });
    startWorker();
    const execution = await runToEnd(define([http('a', {}, { retry: { maxAttempts: 3, delaySeconds: 1 } })]));
    expect(execution.status).toBe('SUCCEEDED');
    expect(stepOf(execution, 'a')).toMatchObject({ attempts: 2, error: null, output: { ok: true } });
  });

  /** Sends the request, then fails like a worker that dies before saving the result. */
  const dyingAfterSend = () => {
    const { services } = createDriver();
    return {
      ...services.executionService,
      runStep: async (step) => {
        await services.executionService.runStep(step);
        throw new Error('worker died');
      },
    };
  };

  test.each([
    ['the response was lost', (execution) => execution, 'RESPONSE_LOST'],
    ['the outcome is unknown', (execution) => ({ ...execution, status: 'RUNNING' }), 'OUTCOME_UNKNOWN'],
  ])('after a crash a POST is not sent again: %s', async (_, change, code) => {
    const steps = [transform('before'), http('pay', { method: 'POST' }), transform('after')];
    const { id } = await execute(await activate(define(steps)));
    expect((await createDriver({ executionService: dyingAfterSend() }).next(id)).status).toBe('RETRY');
    const sent = await ownerDb.integrationExecution.findFirst({ orderBy: { id: 'desc' } });
    const { status } = change(sent);
    await ownerDb.integrationExecution.update({ where: { id: sent.id }, data: { status } });

    await createDriver().next(id);
    const execution = await getExecution(id);
    expect(execution).toMatchObject({ status: 'FAILED', error: { code, stepId: 'pay' } });
    expect(stepOf(execution, 'pay').integrationExecutionId).toBe(sent.id);
    expect(stepOf(execution, 'before').attempts).toBe(0);
    expect(upstream.requests).toHaveLength(1);
  });

  test('after a crash a GET runs again and the execution goes on', async () => {
    const { id } = await execute(await activate(define([http('a'), transform('b', '{{steps.a.output.ok}}')])));
    await createDriver({ executionService: dyingAfterSend() }).next(id);
    await createDriver().next(id);
    const execution = await getExecution(id);
    expect(execution.status).toBe('SUCCEEDED');
    expect(stepOf(execution, 'b').output).toBe(true);
    expect(upstream.requests).toHaveLength(2);
  });

  test('a fault that persists fails the execution instead of leaving it open', async () => {
    const { id } = await execute(await activate(define([http('a')])));
    const executionService = { runStep: async () => { throw new Error('internal detail'); } };
    const driver = createDriver({ executionService });
    const statuses = [];
    for (let result; (result = await driver.next(id)); ) statuses.push(result.status);
    expect(statuses).toEqual(['RETRY', 'RETRY', 'FAILED']);
    const execution = await getExecution(id);
    expect(execution).toMatchObject({ status: 'FAILED', error: { code: 'INTERNAL_ERROR' } });
    expect(stepOf(execution, 'a').status).toBe('FAILED');
    expect(JSON.stringify(execution)).not.toContain('internal detail');
  });

  test('an old job that is delivered again does not disturb its successor', async () => {
    const definition = define([{ id: 'w', type: 'delay', seconds: 60 }, http('a', { method: 'POST' })]);
    const { id } = await execute(await activate(definition));
    const driver = createDriver();
    const first = await driver.pending(id);
    await driver.next(id);
    // As if the worker had died between saving the execution and finishing the job.
    await ownerDb.backgroundJob.update({ where: { id: first.id }, data: { status: 'ACTIVE', finishedAt: null } });
    await driver.run(first);
    expect((await getExecution(id)).status).toBe('WAITING');
    const open = { workflowExecutionId: id, status: 'QUEUED' };
    expect(await ownerDb.backgroundJob.count({ where: open })).toBe(1);
    expect(upstream.requests).toHaveLength(0);
  });
});

describe('cancellation', () => {
  const cancel = (id) => call('post', `/workflow-executions/${id}/cancel`);

  test('a waiting execution stops at once and never continues', async () => {
    const { id } = await execute(await activate(define([{ id: 'w', type: 'delay', seconds: 60 }, http('a')])));
    const driver = createDriver();
    await driver.next(id);
    const job = await driver.pending(id);
    // Cancelling the job alone would leave the execution waiting for ever.
    await call('post', `/jobs/${job.id}/cancel`).expect(409);
    const cancelled = (await cancel(id).expect(200)).body.data;
    expect(cancelled).toMatchObject({ status: 'CANCELLED', steps: [{ id: 'w', status: 'CANCELLED' }] });
    expect(await driver.pending(id)).toBeNull();
    expect((await driver.run(job)).status).toBe('SKIPPED');
    expect((await cancel(id).expect(409)).body.error.code).toBe('EXECUTION_NOT_CANCELLABLE');
  });

  test('a request in progress is recorded, but no further step starts', async () => {
    let release;
    upstream.handler = (_, res) => {
      release = () => upstream.json(res, 200, { ok: true });
    };
    const steps = [http('a', { method: 'POST' }), http('b', { method: 'POST' })];
    const { id } = await execute(await activate(define(steps)));
    startWorker();
    await waitFor(() => release);
    await cancel(id).expect(200);
    release();
    const step = await waitFor(async () => {
      const current = stepOf(await getExecution(id), 'a');
      return current.status !== 'RUNNING' && current;
    });
    expect(step).toMatchObject({ status: 'SUCCEEDED', output: { ok: true } });
    expect(await getExecution(id)).toMatchObject({ status: 'CANCELLED', steps: [{ id: 'a' }] });
    expect(upstream.requests).toHaveLength(1);
  });

  test('nothing starts while the workflow is being deleted', async () => {
    const { id } = await activate(define([transform('a')]));
    let started;
    await ownerDb.$transaction(async (tx) => {
      await tx.workflow.update({ where: { id }, data: { status: 'INACTIVE', deletedAt: new Date() } });
      started = call('post', `/workflows/${id}/execute`, {}).then((res) => res.status);
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(await started).toBe(404);
    expect(await ownerDb.workflowExecution.count({ where: { workflowId: id } })).toBe(0);
  });

  test('deleting a workflow cancels its executions, deactivating does not', async () => {
    const definition = define([{ id: 'w', type: 'delay', seconds: 60 }]);
    const workflow = await activate(definition);
    const { id } = await execute(workflow);
    await call('post', `/workflows/${workflow.id}/deactivate`).expect(200);
    expect((await getExecution(id)).status).toBe('QUEUED');
    await call('delete', `/workflows/${workflow.id}`).expect(204);
    expect((await getExecution(id)).status).toBe('CANCELLED');
  });
});

describe('triggers', () => {
  test('an idempotency key starts one execution, also for simultaneous requests', async () => {
    const workflow = await activate(define([transform('a')]));
    const key = randomUUID();
    const send = (input) =>
      call('post', `/workflows/${workflow.id}/execute`, { input }).set('Idempotency-Key', key);
    const responses = await Promise.all([send({ n: 1 }), send({ n: 1 }), send({ n: 1 })]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 200, 202]);
    expect(new Set(responses.map(({ body }) => body.data.id)).size).toBe(1);
    const conflict = await send({ n: 2 }).expect(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  async function createWebhook() {
    const body = {
      integrationId: integration.id,
      name: 'orders',
      verification: {
        strategy: 'hmac-body',
        signatureHeader: 'x-signature',
        eventId: { in: 'body', name: 'id' },
      },
      signingSecret: 'whsec-0123456789abcdef',
    };
    const path = `/organizations/${organization.id}/webhooks`;
    const { data } = (await api.as(owner).post(path, body).expect(201)).body;
    const deliver = (event, secret = body.signingSecret) => {
      const text = JSON.stringify(event);
      return request(app)
        .post(data.path)
        .set('Content-Type', 'application/json')
        .set('X-Signature', createHmac('sha256', secret).update(text).digest('hex'))
        .send(text);
    };
    return { ...data, deliver };
  }
  const executionsOf = ({ id }) => ownerDb.workflowExecution.findMany({ where: { workflowId: id } });
  const eventsOf = (webhook) => ownerDb.webhookEvent.findMany({ where: { endpointId: webhook.id } });
  const allHandled = (webhook, count) =>
    waitFor(async () => {
      const jobs = await ownerDb.backgroundJob.findMany({ where: { type: 'webhook.process' } });
      const events = await eventsOf(webhook);
      return events.length === count && jobs.every(({ status }) => status === 'COMPLETED') && events;
    });

  test('a webhook event starts each listening workflow once', async () => {
    const webhook = await createWebhook();
    const trigger = { type: 'webhook', webhookId: webhook.id };
    const steps = [transform('a', '{{trigger.body.order.total}}'), transform('b', '{{trigger.event.id}}')];
    const [first, second] = [await activate(define(steps, { trigger })), await activate(define(steps, { trigger }))];
    const manual = await activate(define(steps));
    const worker = startWorker();
    const event = { id: 'evt_1', order: { total: 12 } };
    await webhook.deliver(event).expect(202);
    await webhook.deliver(event).expect(202);
    await webhook.deliver({ id: 'evt_2' }, 'wrong-secret').expect(401);
    const [stored] = await allHandled(webhook, 1);
    expect(stored.status).toBe('PROCESSED');

    const [execution] = await executionsOf(first);
    const done = await finished(execution.id);
    expect(done).toMatchObject({ status: 'SUCCEEDED', trigger: 'WEBHOOK', startedById: null });
    expect(done.steps.map(({ output }) => output)).toEqual([12, stored.id]);
    // The event's job may run twice.
    const { workflowExecutionService } = worker.services;
    const again = {
      organizationId: organization.id,
      webhookId: webhook.id,
      event: { id: stored.id, payload: event, receivedAt: stored.receivedAt },
    };
    await Promise.all([1, 2].map(() => workflowExecutionService.startFromEvent(again)));
    for (const [workflow, count] of [[first, 1], [second, 1], [manual, 0]]) {
      expect(await executionsOf(workflow)).toHaveLength(count);
    }
  });

  test('an event nobody listens to stays RECEIVED', async () => {
    const webhook = await createWebhook();
    const trigger = { type: 'webhook', webhookId: webhook.id };
    const workflow = await activate(define([transform('a')], { trigger }));
    await call('post', `/workflows/${workflow.id}/deactivate`).expect(200);
    startWorker();
    await webhook.deliver({ id: 1 }).expect(202);
    expect((await allHandled(webhook, 1))[0].status).toBe('RECEIVED');
    expect(await executionsOf(workflow)).toHaveLength(0);
  });

  test('a schedule exists once, follows publishing, and ends with deactivation', async () => {
    const at = (pattern) => define([transform('a')], { trigger: { type: 'schedule', pattern } });
    const workflow = await activate(at('0 3 * * *'));
    const path = `/workflows/${workflow.id}`;
    const { queues, dispatcher } = startWorker();
    await waitFor(() => queues.isReady());
    const registered = async () => {
      await Promise.all([dispatcher.syncSchedules(), dispatcher.syncSchedules()]);
      return [...(await queues.schedulesOf(QUEUES.schedules)).values()].map(({ pattern }) => pattern);
    };
    expect(await registered()).toEqual(['0 3 * * *']);
    await call('post', `${path}/activate`).expect(200);
    expect(await registered()).toEqual(['0 3 * * *']);
    await call('patch', path, { revision: 1, definition: at('30 4 * * *') }).expect(200);
    expect(await registered()).toEqual(['0 3 * * *']);
    await call('post', `${path}/publish`).expect(200);
    expect(await registered()).toEqual(['30 4 * * *']);
    await call('post', `${path}/deactivate`).expect(200);
    expect(await registered()).toEqual([]);
  });

  test('each tick starts one execution, and an old tick none', async () => {
    const trigger = { type: 'schedule', pattern: '0 3 * * *' };
    const workflow = await activate(define([transform('a', '{{trigger.scheduledFor}}')], { trigger }));
    const schedule = await ownerDb.workflowSchedule.findFirst({ where: { workflowId: workflow.id } });
    const worker = startWorker();
    const tick = { organizationId: organization.id, workflowId: workflow.id, scheduleId: schedule.id };
    const { startFromSchedule } = worker.services.workflowExecutionService;
    await Promise.all([1000, 1000, 2000].map((tickAt) => startFromSchedule({ ...tick, tickAt })));
    await startFromSchedule({ ...tick, scheduleId: randomUUID(), tickAt: 3000 });
    expect(await executionsOf(workflow)).toHaveLength(2);

    // And through BullMQ itself, faster than a definition may ask for.
    await waitFor(() => worker.queues.isReady());
    await worker.queues.upsertSchedule(QUEUES.schedules, schedule.id, { every: 200 }, tick);
    const all = await waitFor(async () => {
      const rows = await executionsOf(workflow);
      return rows.length >= 4 && rows;
    });
    const done = await finished(all[3].id);
    expect(done).toMatchObject({ status: 'SUCCEEDED', trigger: 'SCHEDULE' });
    expect(Date.parse(done.steps[0].output)).not.toBeNaN();
  });
});

describe('stored data', () => {
  test('is erased after the retention period, while the history stays', async () => {
    const worker = startWorker();
    const execution = await runToEnd(define([transform('a', '{{trigger.body.x}}')]), { x: 'personal' });
    expect((await worker.dispatcher.purgeExpiredRecords()).workflowExecutions).toBe(0);
    const old = new Date(Date.now() - 31 * 86_400_000);
    await ownerDb.workflowExecution.update({ where: { id: execution.id }, data: { finishedAt: old } });
    expect((await worker.dispatcher.purgeExpiredRecords()).workflowExecutions).toBe(1);
    const after = await getExecution(execution.id);
    expect(after).toMatchObject({ status: 'SUCCEEDED', input: null, steps: [{ status: 'SUCCEEDED', output: null }] });
  });

  test('stays readable through a key rotation', async () => {
    const workflow = await activate(
      define([transform('a', '{{trigger.body.x}}'), { id: 'w', type: 'delay', seconds: 1 }, transform('b', '{{steps.a.output}}')]),
    );
    const { id } = await execute(workflow, { x: 'kept' });
    await createDriver().next(id);
    const keys = new Map([[2, Buffer.alloc(32, 2)], [1, Buffer.alloc(32, 1)]]);
    const none = { findMany: async () => [] };
    const only = {
      workflowExecution: ownerDb.workflowExecution,
      workflowStepExecution: ownerDb.workflowStepExecution,
      integrationCredential: none,
      webhookEndpoint: none,
      jobSchedule: none,
      backgroundJob: none,
    };
    const rotated = createSecretBox({ keys, activeVersion: 2 });
    expect(await reencryptSecrets({ ownerDb: only, secretBox: rotated })).toBeGreaterThanOrEqual(2);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await createDriver({ secretBox: rotated }).next(id);
    const [last] = await ownerDb.workflowStepExecution.findMany({ where: { executionId: id, stepId: 'b' } });
    expect(last.status).toBe('SUCCEEDED');
    const context = `workflow-output:${organization.id}:${id}:b`;
    expect(rotated.decrypt({ ciphertext: last.outputCiphertext, keyVersion: 2 }, context)).toBe('kept');
  });
});

describe('metrics', () => {
  /** All series of a metric that are not 0, as { 'label values': number }. */
  async function nonZero(metrics, name) {
    const { values } = await metrics.registry.getSingleMetric(`relayops_workflow_${name}`).get();
    return Object.fromEntries(
      values
        .filter(({ value, metricName }) => value !== 0 && (!metricName || metricName.endsWith('_count')))
        .map(({ labels, value }) => [Object.values(labels).join(' '), value]),
    );
  }
  const drive = async (driver, id) => {
    while (await driver.next(id)) await waitForDue(id);
  };
  /** Makes waiting steps due, so that no test has to wait. */
  const waitForDue = (executionId) =>
    ownerDb.workflowStepExecution.updateMany({
      where: { executionId, status: 'WAITING' },
      data: { resumeAt: new Date() },
    });

  test('count a successful execution and its steps once, over several jobs', async () => {
    const before = (await nonZero(apiMetrics, 'executions_created_total')).MANUAL ?? 0;
    const condition = {
      id: 'c',
      type: 'condition',
      rules: [{ left: 1, operator: 'equals', right: 2 }],
      then: [transform('never')],
    };
    const definition = define([http('a'), condition, { id: 'w', type: 'delay', seconds: 60 }, transform('b')]);
    const { id } = await execute(await activate(definition));
    expect(await nonZero(apiMetrics, 'executions_created_total')).toMatchObject({ MANUAL: before + 1 });

    const driver = createDriver();
    await driver.next(id);
    expect(await nonZero(driver.metrics, 'executions_finished_total')).toEqual({});
    await waitForDue(id);
    await drive(driver, id);
    expect((await getExecution(id)).status).toBe('SUCCEEDED');
    expect(await nonZero(driver.metrics, 'executions_finished_total')).toEqual({ 'MANUAL SUCCEEDED': 1 });
    expect(await nonZero(driver.metrics, 'execution_duration_seconds')).toEqual({ SUCCEEDED: 1 });
    expect(await nonZero(driver.metrics, 'steps_finished_total')).toEqual({
      'http SUCCEEDED': 1,
      'condition SUCCEEDED': 1,
      'transform SKIPPED': 1,
      'delay SUCCEEDED': 1,
      'transform SUCCEEDED': 1,
    });
    // Delays are configured, so their duration says nothing.
    expect(await nonZero(driver.metrics, 'step_duration_seconds')).toEqual({ http: 1, condition: 1, transform: 1 });
  });

  test('retries of a step are not failures, and the final failure counts once', async () => {
    upstream.handler = (_, res) => upstream.json(res, 503, {});
    const retry = { maxAttempts: 3, delaySeconds: 1 };
    const { id } = await execute(await activate(define([http('a', {}, { retry })])));
    const driver = createDriver();
    await drive(driver, id);
    expect((await getExecution(id)).status).toBe('FAILED');
    expect(await nonZero(driver.metrics, 'step_retries_total')).toEqual({ http: 2 });
    expect(await nonZero(driver.metrics, 'step_duration_seconds')).toEqual({ http: 3 });
    expect(await nonZero(driver.metrics, 'steps_finished_total')).toEqual({ 'http FAILED': 1 });
    expect(await nonZero(driver.metrics, 'step_failures_total')).toEqual({ 'http UPSTREAM_ERROR': 1 });
    expect(await nonZero(driver.metrics, 'executions_finished_total')).toEqual({ 'MANUAL FAILED': 1 });
  });

  test('a fault of RelayOps counts as one failure when the last attempt ends', async () => {
    const executionService = {
      runStep: async () => {
        throw new Error('bug');
      },
    };
    const { id } = await execute(await activate(define([http('a')])));
    const driver = createDriver({ executionService });
    const job = await driver.pending(id);
    await driver.run(job);
    expect(await nonZero(driver.metrics, 'executions_finished_total')).toEqual({});
    await driver.run(job);
    await driver.run(job);
    // Delivered once more after it ended.
    await driver.run(job);
    expect((await getExecution(id)).status).toBe('FAILED');
    expect(await nonZero(driver.metrics, 'executions_finished_total')).toEqual({ 'MANUAL FAILED': 1 });
    expect(await nonZero(driver.metrics, 'step_failures_total')).toEqual({ 'http INTERNAL_ERROR': 1 });
  });

  test('cancelling counts once, by request and through deletion', async () => {
    const cancelled = async () =>
      (await nonZero(apiMetrics, 'executions_finished_total'))['MANUAL CANCELLED'] ?? 0;
    const before = await cancelled();
    const workflow = await activate(define([{ id: 'w', type: 'delay', seconds: 60 }]));
    const [first] = [await execute(workflow), await execute(workflow), await execute(workflow)];
    await call('post', `/workflow-executions/${first.id}/cancel`).expect(200);
    await call('post', `/workflow-executions/${first.id}/cancel`).expect(409);
    expect(await cancelled()).toBe(before + 1);
    await call('delete', `/workflows/${workflow.id}`).expect(204);
    expect(await cancelled()).toBe(before + 3);
  });

  test('platform counts cover every organization and identify none', async () => {
    const { id } = await execute(await activate(define([{ id: 'w', type: 'delay', seconds: 60 }])));
    const read = async () => (await prisma.$queryRaw`SELECT * FROM operational_counts()`)[0];
    const queued = await read();
    expect(Object.keys(queued).sort()).toEqual(
      ['oldest_unpublished_seconds', 'queued', 'running', 'unpublished_jobs', 'waiting'],
    );
    expect(queued).toMatchObject({ queued: 1, waiting: 0, unpublished_jobs: 1 });
    await createDriver().next(id);
    expect(await read()).toMatchObject({ queued: 0, waiting: 1 });
  });

  test('a worker exposes no customer data', async () => {
    const metrics = createMetrics();
    const secret = 'customer-secret-in-the-input';
    const workflow = await activate(define([http('customer_step', { path: `/${secret}` })]));
    const { id } = await execute(workflow, { secret });
    startWorker(metrics);
    await finished(id);
    const text = await metrics.render();
    expect(text).toContain('relayops_integration_executions_total{connector="rest",trigger="WORKFLOW",status="SUCCEEDED"} 1');
    for (const value of [secret, id, workflow.id, organization.id, owner.id, integration.id, 'customer_step', CREDENTIAL, upstream.url]) {
      expect(text).not.toContain(value);
    }
  });
});
