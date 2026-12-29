import { randomUUID } from 'node:crypto';
import { createPrismaClient } from '../database/client.js';
import { reencryptSecrets } from '../database/reencrypt-secrets.js';
import { BaseConnector } from '../modules/connectors/base-connector.js';
import { JsonPlaceholderConnector } from '../modules/connectors/json-placeholder.connector.js';
import { PostmanEchoConnector } from '../modules/connectors/postman-echo.connector.js';
import { createConnectorRegistry } from '../modules/connectors/registry.js';
import { RestConnector } from '../modules/connectors/rest.connector.js';
import { createSecretBox } from '../utils/secret-box.js';
import { createApi } from './helpers/api.js';
import { createLocalHttpClient, startMockServer } from './helpers/mock-server.js';
import { createTestApp } from './helpers/test-app.js';
import { OWNER_URL, testEnv } from './helpers/test-env.js';

/** Like Slack: failures arrive as { ok: false } in a 200 response. */
class OkFlagConnector extends BaseConnector {
  key = 'test-ok-flag';
  name = 'OK flag';
  description = 'For tests';
  authTypes = ['BEARER'];
  constructor(baseUrl) {
    super();
    this.baseUrl = baseUrl;
  }
  getBaseUrl() {
    return this.baseUrl;
  }
  detectError(response) {
    if (response.data?.ok === false) return { code: 'UPSTREAM_REJECTED', message: 'Refused' };
    return super.detectError(response);
  }
}

const SECRET = 'sk_live_very-secret-value';
const prisma = createPrismaClient(testEnv.DATABASE_URL);
const ownerDb = createPrismaClient(OWNER_URL);
let upstream;
let other;
let app;
let logs;
let api;
let owner;
let organization;
let base;

beforeAll(async () => {
  [upstream, other] = await Promise.all([startMockServer(), startMockServer()]);
  await ownerDb.connector.upsert({
    where: { key: 'test-ok-flag' },
    create: { key: 'test-ok-flag', name: 'OK flag', description: 'For tests' },
    update: {},
  });
  const connectors = createConnectorRegistry([
    new RestConnector(),
    new JsonPlaceholderConnector({ baseUrl: upstream.url }),
    new PostmanEchoConnector({ baseUrl: upstream.url }),
    new OkFlagConnector(upstream.url),
  ]);
  const httpClient = createLocalHttpClient();
  ({ app, logs } = createTestApp({ prisma, connectors, httpClient }));
  api = createApi(app);
  owner = await api.registerUser('owner');
  organization = await api.createOrganization(owner);
  base = `/organizations/${organization.id}`;
});
beforeEach(() => {
  upstream.reset();
  other.reset();
});
afterAll(() =>
  Promise.all([prisma.$disconnect(), ownerDb.$disconnect(), upstream.close(), other.close()]),
);

async function createIntegration({ connector = 'rest', config, credentials } = {}) {
  const defaults = connector === 'rest' ? { baseUrl: `${upstream.url}/api` } : {};
  const body = { connector, name: `i-${randomUUID()}`, config: { ...defaults, ...config } };
  const { data } = (await api.as(owner).post(`${base}/integrations`, body).expect(201)).body;
  const path = `${base}/integrations/${data.id}`;
  if (credentials) await api.as(owner).put(`${path}/credentials`, credentials).expect(200);
  return { ...data, path };
}
const execute = (integration, input = {}) =>
  api.as(owner).post(`${integration.path}/execute`, { method: 'GET', path: '/items', ...input });
const run = async (integration, input) => (await execute(integration, input).expect(201)).body.data;

describe('management', () => {
  test('the catalog describes each connector and its settings', async () => {
    const { data } = (await api.as(owner).get('/connectors').expect(200)).body;
    const rest = data.find(({ key }) => key === 'rest');
    expect(rest.authTypes).toContain('BASIC');
    expect(rest.configSchema.required).toEqual(['baseUrl']);
    await api.as().get('/connectors').expect(401);
  });

  test('create, read, list, update, disable and delete', async () => {
    const created = await createIntegration();
    const { path, ...expected } = created;
    expect(expected).toMatchObject({
      connector: 'rest',
      enabled: true,
      connectionStatus: 'UNTESTED',
      config: { timeoutMs: 10_000, retry: { maxAttempts: 1, baseDelayMs: 500 }, testPath: '/' },
      credentials: { type: 'NONE', configured: false, updatedAt: null, expiresAt: null },
    });
    const client = api.as(owner);
    expect((await client.get(path).expect(200)).body.data).toEqual(expected);
    const list = await client.get(`${base}/integrations?limit=100`).expect(200);
    expect(list.body.data).toContainEqual(expected);

    await client.patch(path, { enabled: false }).expect(200);
    const refused = await execute(created).expect(409);
    expect(refused.body.error.code).toBe('INTEGRATION_DISABLED');
    await client.patch(path, { enabled: true, name: 'Renamed' }).expect(200);
    const execution = (await run(created)).execution;

    await client.delete(path).expect(204);
    await client.get(path).expect(404);
    await execute(created).expect(404);
    // History outlives the integration, and the name can be used again.
    await client.get(`${base}/executions/${execution.id}`).expect(200);
    const body = { connector: 'rest', name: 'Renamed', config: { baseUrl: upstream.url } };
    await client.post(`${base}/integrations`, body).expect(201);
    await client.post(`${base}/integrations`, body).expect(409);
  });

  test.each([
    ['an unknown connector', { connector: 'nope' }],
    ['a missing base URL', { config: {} }],
    ['an unknown setting', { config: { baseUrl: 'https://a.example', extra: 1 } }],
    ['a secret in plain headers', { config: { baseUrl: 'https://a.example', headers: { Authorization: 'x' } } }],
    ['a loopback base URL', { config: { baseUrl: 'https://[::1]/' } }],
    ['a base URL with credentials', { config: { baseUrl: 'https://u:p@a.example' } }],
  ])('rejects %s', async (_, change) => {
    const body = { connector: 'rest', name: 'x', config: {}, ...change };
    await api.as(owner).post(`${base}/integrations`, body).expect(400);
  });

  test('a connector switched off in the catalog cannot be used', async () => {
    const integration = await createIntegration({ connector: 'json-placeholder' });
    const where = { key: 'json-placeholder' };
    await ownerDb.connector.update({ where, data: { enabled: false } });
    try {
      const res = await execute(integration).expect(409);
      expect(res.body.error.code).toBe('CONNECTOR_UNAVAILABLE');
    } finally {
      await ownerDb.connector.update({ where, data: { enabled: true } });
    }
  });
});

describe('credentials', () => {
  test.each([
    ['API_KEY in a header', { type: 'API_KEY', name: 'X-Api-Key', value: SECRET }, ({ headers }) => headers['x-api-key'], SECRET],
    ['API_KEY in the query', { type: 'API_KEY', in: 'query', name: 'key', value: SECRET }, ({ url }) => url, `/api/items?key=${SECRET}`],
    ['BEARER', { type: 'BEARER', token: SECRET }, ({ headers }) => headers.authorization, `Bearer ${SECRET}`],
    ['BASIC', { type: 'BASIC', username: 'ada', password: SECRET }, ({ headers }) => headers.authorization, `Basic ${Buffer.from(`ada:${SECRET}`).toString('base64')}`],
    ['OAUTH2', { type: 'OAUTH2', accessToken: SECRET }, ({ headers }) => headers.authorization, `Bearer ${SECRET}`],
  ])('%s is sent to the service, and nowhere else', async (_, credentials, read, expected) => {
    const integration = await createIntegration();
    const saved = await api.as(owner).put(`${integration.path}/credentials`, credentials).expect(200);
    expect(saved.body.data.credentials).toMatchObject({ type: credentials.type, configured: true });
    const stored = await ownerDb.integrationCredential.findFirst({
      where: { integrationId: integration.id },
    });
    expect(JSON.stringify(stored)).not.toContain(SECRET);

    // The service echoes everything, as a debugging endpoint would.
    upstream.handler = (request, res) =>
      upstream.json(res, 200, request, { 'x-request-id': `id-${SECRET}` });
    const result = await run(integration);
    expect(read(upstream.requests[0])).toBe(expected);

    const encoded = Buffer.from(`ada:${SECRET}`).toString('base64');
    const visible = [
      saved.text,
      JSON.stringify(result),
      (await api.as(owner).get(integration.path)).text,
      (await api.as(owner).get(`${base}/executions?integrationId=${integration.id}`)).text,
      JSON.stringify(await ownerDb.integrationExecution.findMany()),
      JSON.stringify(logs),
    ].join('\n');
    expect(visible).toContain('[REDACTED]');
    expect(visible).not.toContain(SECRET);
    expect(visible).not.toContain(encoded);
  });

  test('can be replaced, and once revoked nothing is sent without them', async () => {
    const integration = await createIntegration({ credentials: { type: 'BEARER', token: 'first-token' } });
    const path = `${integration.path}/credentials`;
    await api.as(owner).put(path, { type: 'BEARER', token: 'second-token' }).expect(200);
    await run(integration);
    expect(upstream.requests[0].headers.authorization).toBe('Bearer second-token');

    await api.as(owner).delete(path).expect(204);
    const count = await ownerDb.integrationCredential.count({ where: { integrationId: integration.id } });
    expect(count).toBe(0);
    const res = await execute(integration).expect(409);
    expect(res.body.error.code).toBe('CREDENTIALS_REQUIRED');
    expect(upstream.requests).toHaveLength(1);
    await api.as(owner).put(path, { type: 'NONE' }).expect(200);
    await run(integration);
  });

  test('are erased when the integration is pointed at another server', async () => {
    const credentials = { type: 'BEARER', token: SECRET };
    const integration = await createIntegration({ credentials });
    const samePlace = { config: { baseUrl: `${upstream.url}/v2` } };
    const kept = await api.as(owner).patch(integration.path, samePlace).expect(200);
    expect(kept.body.data.credentials.configured).toBe(true);

    const moved = await api
      .as(owner)
      .patch(integration.path, { config: { baseUrl: other.url } })
      .expect(200);
    expect(moved.body.data.credentials).toMatchObject({ type: 'BEARER', configured: false });
    await execute(integration).expect(409);
    expect(other.requests).toHaveLength(0);
  });

  test('that have expired are not sent', async () => {
    const credentials = { type: 'OAUTH2', accessToken: SECRET, expiresAt: '2020-01-01T00:00:00Z' };
    const res = await execute(await createIntegration({ credentials })).expect(409);
    expect(res.body.error.code).toBe('CREDENTIALS_EXPIRED');
  });

  test('are erased when the integration is deleted', async () => {
    const integration = await createIntegration({ credentials: { type: 'BEARER', token: SECRET } });
    await api.as(owner).delete(integration.path).expect(204);
    const where = { integrationId: integration.id };
    expect(await ownerDb.integrationCredential.count({ where })).toBe(0);
  });

  test('of an unsupported type, or able to inject headers, are rejected without echoing them', async () => {
    const plain = await createIntegration({ connector: 'json-placeholder' });
    const rest = await createIntegration();
    for (const [integration, credentials] of [
      [plain, { type: 'BEARER', token: SECRET }],
      [rest, { type: 'BEARER', token: `${SECRET}\r\nX-Evil: 1` }],
      [rest, { type: 'API_KEY', name: 'Host', value: SECRET }],
    ]) {
      const res = await api.as(owner).put(`${integration.path}/credentials`, credentials).expect(400);
      expect(res.text).not.toContain(SECRET);
    }
  });

  test('stay usable through a key rotation', async () => {
    const integration = await createIntegration({ credentials: { type: 'BEARER', token: SECRET } });
    const keys = [2, 1].map((n) => `${n}:${Buffer.alloc(32, n).toString('base64')}`);
    const keyMap = new Map([[2, Buffer.alloc(32, 2)], [1, Buffer.alloc(32, 1)]]);
    // Other test files use key 1, so convert only this credential.
    const only = {
      integrationCredential: {
        findMany: ({ where }) =>
          ownerDb.integrationCredential.findMany({ where: { ...where, integrationId: integration.id } }),
        updateMany: (args) => ownerDb.integrationCredential.updateMany(args),
      },
      webhookEndpoint: { findMany: async () => [] },
      jobSchedule: { findMany: async () => [] },
      backgroundJob: { findMany: async () => [] },
      workflowExecution: { findMany: async () => [] },
      workflowStepExecution: { findMany: async () => [] },
    };
    const secretBox = createSecretBox({ keys: keyMap, activeVersion: 2 });
    expect(await reencryptSecrets({ ownerDb: only, secretBox })).toBe(1);
    expect(await reencryptSecrets({ ownerDb: only, secretBox })).toBe(0);

    const env = { ENCRYPTION_KEYS: keys[0] };
    const httpClient = createLocalHttpClient();
    const rotated = createApi(createTestApp({ prisma, env, httpClient }).app);
    await rotated
      .as(owner)
      .post(`${integration.path}/execute`, { method: 'GET', path: '/' })
      .expect(201);
    expect(upstream.requests[0].headers.authorization).toBe(`Bearer ${SECRET}`);
  });
});

describe('execution', () => {
  test.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])('%s sends the request and records it', async (method) => {
    const integration = await createIntegration({ config: { headers: { 'X-Env': 'test' } } });
    const body = method === 'GET' ? undefined : { name: 'x' };
    upstream.handler = (_, res) => upstream.json(res, 200, { id: 7 }, { 'set-cookie': 'a=b' });
    const input = { method, path: '/items/7', query: { q: '1' }, body };
    const { execution, response } = await run(integration, input);

    const [sent] = upstream.requests;
    expect(sent).toMatchObject({ method, url: '/api/items/7?q=1' });
    expect(sent.headers).toMatchObject({ 'x-env': 'test', 'user-agent': 'RelayOps/1.0' });
    // Nothing about the caller or this API is passed on.
    for (const name of ['authorization', 'cookie', 'x-request-id', 'x-forwarded-for']) {
      expect(sent.headers).not.toHaveProperty(name);
    }
    expect(sent.body).toBe(body ? '{"name":"x"}' : '');
    expect(response).toEqual({
      status: 200,
      headers: { 'content-type': 'application/json' },
      data: { id: 7 },
    });
    expect(execution).toMatchObject({
      status: 'SUCCEEDED',
      trigger: 'MANUAL',
      method,
      url: `${upstream.url}/api/items/7`,
      httpStatus: 200,
      attempts: 1,
      durationMs: expect.any(Number),
      error: null,
      request: { queryNames: ['q'], bodyBytes: sent.body.length },
      response: { contentType: 'application/json', bodyBytes: 8 },
      requestedById: owner.id,
    });
    const saved = await api.as(owner).get(`${base}/executions/${execution.id}`).expect(200);
    expect(saved.body.data).toEqual(execution);
    expect(logs).toContainEqual(
      expect.objectContaining({ executionId: execution.id, status: 'SUCCEEDED', httpStatus: 200 }),
    );
  });

  test.each([
    [401, 'UPSTREAM_AUTH_FAILED'],
    [404, 'UPSTREAM_REJECTED'],
    [500, 'UPSTREAM_ERROR'],
  ])('a %i answer is a recorded failure, not an API error', async (status, code) => {
    upstream.handler = (_, res) => upstream.json(res, status, { detail: 'no' });
    const { execution, response } = await run(await createIntegration());
    expect(execution).toMatchObject({ status: 'FAILED', httpStatus: status, error: { code } });
    expect(response.data).toEqual({ detail: 'no' });
  });

  test('timeouts and refused destinations are recorded', async () => {
    upstream.handler = () => {};
    const slow = await run(await createIntegration({ config: { timeoutMs: 500 } }));
    expect(slow).toMatchObject({
      execution: { status: 'FAILED', httpStatus: null, error: { code: 'TIMEOUT' } },
      response: null,
    });

    // The strict client, as in production. localhost passes the URL check and is stopped at DNS.
    const strict = createApi(createTestApp({ prisma }).app).as(owner);
    const config = { baseUrl: `https://localhost:${upstream.port}` };
    const body = { connector: 'rest', name: `ssrf-${randomUUID()}`, config };
    const { id } = (await strict.post(`${base}/integrations`, body).expect(201)).body.data;
    const res = await strict.post(`${base}/integrations/${id}/execute`, { method: 'GET', path: '/' });
    expect(res.body.data.execution.error.code).toBe('DESTINATION_BLOCKED');
    expect(upstream.requests).toHaveLength(1);
  });

  test('non-JSON, broken JSON, binary and empty bodies are handled', async () => {
    const integration = await createIntegration();
    const answer = (contentType, body) => (_, res) => {
      res.writeHead(200, contentType ? { 'content-type': contentType } : {});
      res.end(body);
    };
    const dataFor = async (handler) => {
      upstream.handler = handler;
      return (await run(integration)).response.data;
    };
    expect(await dataFor(answer('text/plain', 'hello'))).toBe('hello');
    expect(await dataFor(answer('application/json', '{oops'))).toBe('{oops');
    expect(await dataFor(answer('image/png', Buffer.from([1, 2])))).toBeNull();
    expect(await dataFor(answer(null, ''))).toBeNull();
  });

  test('a new connector works without changing the engine', async () => {
    const credentials = { type: 'BEARER', token: 'some-token' };
    const integration = await createIntegration({ connector: 'test-ok-flag', credentials });
    upstream.handler = (_, res) => upstream.json(res, 200, { ok: false });
    expect((await run(integration)).execution).toMatchObject({
      status: 'FAILED',
      httpStatus: 200,
      error: { code: 'UPSTREAM_REJECTED' },
    });
  });

  test.each([
    { path: 'items' },
    { path: '/items?a=1' },
    { path: '/../secret' },
    { method: 'TRACE' },
    { body: {} },
    { headers: { Host: 'internal' } },
    { headers: { Authorization: 'x' } },
    { url: 'http://127.0.0.1' },
  ])('rejects %j', async (input) => {
    await execute(await createIntegration(), input).expect(400);
    expect(upstream.requests).toHaveLength(0);
  });
});

describe('retries', () => {
  const retry = { maxAttempts: 3, baseDelayMs: 50 };
  const failTimes = (count, status = 503, headers) => (_, res) =>
    upstream.requests.length <= count
      ? upstream.json(res, status, {}, headers)
      : upstream.json(res, 200, {});

  test('GET is repeated after temporary failures', async () => {
    const integration = await createIntegration({ config: { retry } });
    upstream.handler = failTimes(2);
    expect((await run(integration)).execution).toMatchObject({ status: 'SUCCEEDED', attempts: 3 });
    upstream.reset();
    upstream.handler = failTimes(9);
    expect((await run(integration)).execution).toMatchObject({ status: 'FAILED', attempts: 3 });
  });

  test('other methods, permanent failures and long waits are not repeated', async () => {
    const integration = await createIntegration({ config: { retry } });
    const attemptsFor = async (handler, input) => {
      upstream.reset();
      upstream.handler = handler;
      await run(integration, input);
      return upstream.requests.length;
    };
    expect(await attemptsFor(failTimes(9), { method: 'POST' })).toBe(1);
    expect(await attemptsFor(failTimes(9, 404))).toBe(1);
    expect(await attemptsFor(failTimes(9, 429, { 'retry-after': '3600' }))).toBe(1);
    expect(await attemptsFor(failTimes(1, 429, { 'retry-after': '0' }))).toBe(2);
  });
});

describe('idempotency', () => {
  test('one key sends one request, even when repeated at the same time', async () => {
    const integration = await createIntegration();
    const key = randomUUID();
    const send = (input) =>
      execute(integration, { method: 'POST', ...input }).set('Idempotency-Key', key);
    const results = await Promise.all([send(), send(), send()]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 200, 201]);
    expect(new Set(results.map(({ body }) => body.data.execution.id)).size).toBe(1);

    const replay = (await send().expect(200)).body;
    expect(replay).toMatchObject({ data: { execution: { status: 'SUCCEEDED' }, response: null }, meta: { replayed: true } });
    expect(upstream.requests).toHaveLength(1);

    const conflict = await send({ path: '/different' }).expect(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });
});

describe('connection test', () => {
  test('updates the connection status in both directions', async () => {
    const integration = await createIntegration({ config: { testPath: '/ping' } });
    const statusAfterTest = async () => {
      const res = await api.as(owner).post(`${integration.path}/test`).expect(200);
      expect(res.body.data.trigger).toBe('TEST');
      const { data } = (await api.as(owner).get(integration.path)).body;
      expect(data.lastTestedAt).not.toBeNull();
      return data.connectionStatus;
    };
    expect(await statusAfterTest()).toBe('HEALTHY');
    expect(upstream.requests[0].url).toBe('/api/ping');
    upstream.handler = (_, res) => upstream.json(res, 401, {});
    expect(await statusAfterTest()).toBe('FAILING');
  });
});

describe('authorization and isolation', () => {
  test('admins manage and run integrations; members only read', async () => {
    const integration = await createIntegration();
    const admin = await api.addMember(organization, owner, 'ADMIN');
    const member = await api.addMember(organization, owner, 'MEMBER');
    const body = { method: 'GET', path: '/' };

    await api.as(admin).post(`${integration.path}/execute`, body).expect(201);
    await api.as(admin).patch(integration.path, { enabled: true }).expect(200);

    const client = api.as(member);
    await client.get(integration.path).expect(200);
    await client.get(`${base}/executions`).expect(200);
    await client.post(`${base}/integrations`, {}).expect(403);
    await client.patch(integration.path, { enabled: false }).expect(403);
    await client.delete(integration.path).expect(403);
    await client.put(`${integration.path}/credentials`, { type: 'NONE' }).expect(403);
    await client.delete(`${integration.path}/credentials`).expect(403);
    await client.post(`${integration.path}/test`).expect(403);
    await client.post(`${integration.path}/execute`, body).expect(403);
  });

  test('another organization cannot reach an integration or its history, by either path', async () => {
    const integration = await createIntegration();
    const { execution } = await run(integration);
    upstream.reset();
    const mallory = await api.registerUser('mallory');
    const own = `/organizations/${(await api.createOrganization(mallory)).id}`;
    const client = api.as(mallory);
    for (const prefix of [base, own]) {
      const path = `${prefix}/integrations/${integration.id}`;
      await client.get(path).expect(404);
      await client.patch(path, { enabled: false }).expect(404);
      await client.delete(path).expect(404);
      await client.put(`${path}/credentials`, { type: 'NONE' }).expect(404);
      await client.post(`${path}/test`).expect(404);
      await client.post(`${path}/execute`, { method: 'GET', path: '/' }).expect(404);
      await client.get(`${prefix}/executions/${execution.id}`).expect(404);
    }
    const history = await client.get(`${own}/executions?integrationId=${integration.id}`).expect(200);
    expect(history.body.data).toEqual([]);
    expect(upstream.requests).toHaveLength(0);
  });

  test('the execution limit is counted per organization', async () => {
    const limited = createTestApp({
      prisma,
      env: { EXECUTION_RATE_LIMIT_MAX: '1' },
      httpClient: createLocalHttpClient(),
    });
    const client = createApi(limited.app);
    const integration = await createIntegration();
    const send = () => client.as(owner).post(`${integration.path}/execute`, { method: 'GET', path: '/' });
    await send().expect(201);
    await send().expect(429);

    const stranger = await client.registerUser('b');
    const org = await client.createOrganization(stranger);
    const body = { connector: 'rest', name: 'x', config: { baseUrl: upstream.url } };
    const path = `/organizations/${org.id}/integrations`;
    const { id } = (await client.as(stranger).post(path, body).expect(201)).body.data;
    await client.as(stranger).post(`${path}/${id}/execute`, { method: 'GET', path: '/' }).expect(201);
  });
});
