import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { createPrismaClient } from '../database/client.js';
import { createApi } from './helpers/api.js';
import { createTestApp } from './helpers/test-app.js';
import { OWNER_URL, testEnv } from './helpers/test-env.js';

/**
 * Tries every organization route as a user of another organization. The routes
 * come from the running application, so a new one without an entry here fails.
 */
const prisma = createPrismaClient(testEnv.DATABASE_URL);
const ownerDb = createPrismaClient(OWNER_URL);
const { app } = createTestApp({ prisma });
const api = createApi(app);

const MOUNTS = ['/auth', '/connectors', '/organizations', '/jobs', '/workflows', '/workflow-executions', '/queues', '/invitations'];

/** "GET /organizations/:organizationId/members" and so on, from Express itself. */
function listRoutes(router, prefix = '') {
  return router.stack.flatMap((layer) => {
    if (layer.route) {
      const methods = Object.keys(layer.route.methods).filter((method) => method !== '_all');
      return methods.map((method) => `${method.toUpperCase()} ${prefix}${layer.route.path}`.replace(/(.)\/$/, '$1'));
    }
    if (!layer.handle.stack) return [];
    const matches = (path) => !layer.slash && layer.matchers.some((match) => match(path));
    if (prefix === '') {
      if (matches('/api/v1')) return listRoutes(layer.handle, '/api/v1');
      return [];
    }
    if (prefix !== '/api/v1') return listRoutes(layer.handle, prefix);
    const mount = MOUNTS.find(matches);
    if (!mount) throw new Error('A router is mounted at a path this test does not know');
    return listRoutes(layer.handle, `${prefix}${mount}`);
  });
}

/** Routes that concern only the caller, or nobody. */
const NOT_ORGANIZATION_DATA = [
  'GET /',
  'POST /auth/register',
  'POST /auth/login',
  'POST /auth/refresh',
  'POST /auth/logout',
  'GET /auth/me',
  'GET /connectors',
  'POST /organizations',
  'GET /organizations',
  // Needs a secret token and the invited address. Tested in organizations.test.js.
  'POST /invitations/accept',
];

const definition = { schemaVersion: 1, trigger: { type: 'manual' }, steps: [{ id: 'a', type: 'transform', output: 1 }] };
const EXECUTE = { method: 'GET', path: '/' };
const VERIFICATION = { strategy: 'hmac-body', signatureHeader: 'x-signature' };

/** Route: a valid body, so that nothing but the tenant check can refuse it. */
const ORGANIZATION_ROUTES = {
  'GET /organizations/:organizationId': null,
  'PATCH /organizations/:organizationId': { name: 'Taken over' },
  'GET /organizations/:organizationId/members': null,
  'PATCH /organizations/:organizationId/members/:memberId': { role: 'MEMBER' },
  'DELETE /organizations/:organizationId/members/:memberId': null,
  'POST /organizations/:organizationId/invitations': { email: 'x@example.com', role: 'ADMIN' },
  'GET /organizations/:organizationId/invitations': null,
  'POST /organizations/:organizationId/invitations/:invitationId/resend': null,
  'DELETE /organizations/:organizationId/invitations/:invitationId': null,
  'POST /organizations/:organizationId/integrations': { connector: 'rest', name: 'x', config: { baseUrl: 'https://example.com' } },
  'GET /organizations/:organizationId/integrations': null,
  'GET /organizations/:organizationId/integrations/:integrationId': null,
  'PATCH /organizations/:organizationId/integrations/:integrationId': { enabled: false },
  'DELETE /organizations/:organizationId/integrations/:integrationId': null,
  'PUT /organizations/:organizationId/integrations/:integrationId/credentials': { type: 'BEARER', token: 'stolen' },
  'DELETE /organizations/:organizationId/integrations/:integrationId/credentials': null,
  'POST /organizations/:organizationId/integrations/:integrationId/test': null,
  'POST /organizations/:organizationId/integrations/:integrationId/execute': EXECUTE,
  'POST /organizations/:organizationId/integrations/:integrationId/jobs': { request: EXECUTE },
  'POST /organizations/:organizationId/integrations/:integrationId/schedules': { name: 'x', pattern: '0 * * * *', request: EXECUTE },
  'GET /organizations/:organizationId/schedules': null,
  'DELETE /organizations/:organizationId/schedules/:scheduleId': null,
  'GET /organizations/:organizationId/executions': null,
  'GET /organizations/:organizationId/executions/:executionId': null,
  'POST /organizations/:organizationId/webhooks': { integrationId: ':integrationId', name: 'x', verification: VERIFICATION },
  'GET /organizations/:organizationId/webhooks': null,
  'GET /organizations/:organizationId/webhooks/:webhookId': null,
  'PATCH /organizations/:organizationId/webhooks/:webhookId': { enabled: false },
  'DELETE /organizations/:organizationId/webhooks/:webhookId': null,
  'GET /organizations/:organizationId/webhooks/:webhookId/events': null,
  'GET /organizations/:organizationId/webhooks/:webhookId/events/:eventId': null,
  'GET /organizations/:organizationId/webhooks/:webhookId/deliveries': null,
  'GET /jobs': null,
  'GET /jobs/:jobId': null,
  'POST /jobs/:jobId/cancel': null,
  'GET /queues/health': null,
  'POST /workflows': { name: 'x', definition },
  'GET /workflows': null,
  'GET /workflows/:workflowId': null,
  'PATCH /workflows/:workflowId': { revision: 1, name: 'Taken over' },
  'DELETE /workflows/:workflowId': null,
  'POST /workflows/:workflowId/duplicate': {},
  'POST /workflows/:workflowId/publish': {},
  'POST /workflows/:workflowId/activate': null,
  'POST /workflows/:workflowId/deactivate': null,
  'POST /workflows/:workflowId/execute': {},
  'GET /workflows/:workflowId/executions': null,
  'GET /workflow-executions/:executionId': null,
  'POST /workflow-executions/:executionId/cancel': null,
};

let attacker;
let attackerIds;
let victimIds;

async function createTenant(name) {
  const owner = await api.registerUser(name);
  const { id: organizationId } = await api.createOrganization(owner);
  const as = api.as(owner);
  const base = `/organizations/${organizationId}`;
  const query = `?organizationId=${organizationId}`;
  const created = async (req, status = 201) => (await req.expect(status)).body.data;

  const { id: invitationId } = await created(as.post(`${base}/invitations`, { email: `${randomUUID()}@example.com`, role: 'MEMBER' }));
  const [{ id: memberId }] = (await as.get(`${base}/members`).expect(200)).body.data;
  const config = { baseUrl: 'https://example.com' };
  const { id: integrationId } = await created(as.post(`${base}/integrations`, { connector: 'rest', name: 'crm', config }));
  await as.put(`${base}/integrations/${integrationId}/credentials`, { type: 'BEARER', token: `secret-of-${name}` }).expect(200);
  const { id: jobId } = await created(as.post(`${base}/integrations/${integrationId}/jobs`, { request: EXECUTE }), 202);
  const schedule = { name: 'x', pattern: '0 * * * *', request: EXECUTE };
  const { id: scheduleId } = await created(as.post(`${base}/integrations/${integrationId}/schedules`, schedule));

  const webhook = await created(as.post(`${base}/webhooks`, { integrationId, name: 'orders', verification: VERIFICATION }));
  const body = JSON.stringify({ private: `payload-of-${name}` });
  const signature = createHmac('sha256', webhook.signingSecret).update(body).digest('hex');
  await request(app).post(webhook.path).set({ 'x-signature': signature, 'content-type': 'application/json' }).send(body).expect(202);
  const event = await ownerDb.webhookEvent.findFirst({ where: { organizationId } });
  const execution = await ownerDb.integrationExecution.create({
    data: { organizationId, integrationId, trigger: 'MANUAL', status: 'SUCCEEDED', method: 'GET', url: 'https://example.com/', requestMeta: {}, requestFingerprint: 'x' },
  });

  const { id: workflowId } = await created(as.post(`/workflows${query}`, { name: 'Flow', definition }));
  await as.post(`/workflows/${workflowId}/publish${query}`).expect(200);
  await as.post(`/workflows/${workflowId}/activate${query}`).expect(200);
  const run = await created(as.post(`/workflows/${workflowId}/execute${query}`, {}), 202);
  return {
    owner,
    ids: {
      organizationId, invitationId, memberId, integrationId, jobId, scheduleId, webhookId: webhook.id,
      eventId: event.id, executionId: execution.id, workflowId, workflowExecutionId: run.id,
    },
  };
}

/** Everything the database holds for an organization. */
async function snapshot(organizationId) {
  const tables = await ownerDb.$queryRaw`
    SELECT table_name AS name FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'organization_id' ORDER BY 1`;
  const rows = {};
  for (const { name } of tables) {
    [rows[name]] = await ownerDb.$queryRawUnsafe(
      `SELECT count(*)::int AS count, md5(string_agg(t::text, '' ORDER BY t::text)) AS hash FROM "${name}" t WHERE organization_id = $1::uuid`,
      organizationId,
    );
  }
  rows.organizations = await ownerDb.organization.findUnique({ where: { id: organizationId } });
  return rows;
}

function send(route, ids, user) {
  const [method, template] = route.split(' ');
  const fill = (text) => text.replace(/:(\w+)/g, (_, name) =>
    (name === 'executionId' && template.startsWith('/workflow-executions') ? ids.workflowExecutionId : ids[name]) ?? `:${name}`);
  const path = template.startsWith('/organizations')
    ? fill(template)
    : `${fill(template)}?organizationId=${ids.organizationId}`;
  const body = ORGANIZATION_ROUTES[route];
  return api.as(user)[method.toLowerCase()](path, body === null ? undefined : JSON.parse(
    JSON.stringify(body).replace('":integrationId"', JSON.stringify(ids.integrationId)),
  ));
}

beforeAll(async () => {
  const [attacking, attacked] = [await createTenant('attacker'), await createTenant('victim')];
  attacker = attacking.owner;
  attackerIds = attacking.ids;
  victimIds = attacked.ids;
});
afterAll(() => Promise.all([prisma.$disconnect(), ownerDb.$disconnect()]));

test('every route is either listed here or holds no organization data', () => {
  const actual = listRoutes(app.router).map((route) => route.replace('/api/v1', '').replace(/ $/, ' /'));
  expect(actual.length).toBeGreaterThan(50);
  expect(actual.sort()).toEqual([...NOT_ORGANIZATION_DATA, ...Object.keys(ORGANIZATION_ROUTES)].sort());
});

describe('an outsider', () => {
  let before;
  beforeAll(async () => {
    before = await snapshot(victimIds.organizationId);
    expect(Object.values(before).filter((table) => table.count > 0).length).toBeGreaterThanOrEqual(12);
  });
  afterAll(async () => {
    // Refusing is not enough: nothing may have changed either.
    expect(await snapshot(victimIds.organizationId)).toEqual(before);
  });

  test.each(Object.keys(ORGANIZATION_ROUTES))('is refused: %s', async (route) => {
    const res = await send(route, victimIds, attacker);
    expect([res.status, res.body.error?.code]).toEqual([404, 'NOT_FOUND']);
    expect(res.text).not.toMatch(/victim|crm/);
  });

  const withResource = Object.keys(ORGANIZATION_ROUTES).filter(
    (route) => /:(?!organizationId)/.test(route) || JSON.stringify(ORGANIZATION_ROUTES[route])?.includes(':integrationId'),
  );
  test.each(withResource)('cannot reach it through the own organization: %s', async (route) => {
    const res = await send(route, { ...victimIds, organizationId: attackerIds.organizationId }, attacker);
    expect([res.status, res.body.error?.code]).toEqual([404, 'NOT_FOUND']);
    expect(res.text).not.toMatch(/victim/);
  });

  test('lists of the own organization contain nothing of others', async () => {
    const lists = Object.keys(ORGANIZATION_ROUTES).filter((route) => /^GET .*s$/.test(route) && !/health/.test(route));
    expect(lists.length).toBeGreaterThanOrEqual(10);
    for (const route of lists) {
      const res = await send(route, attackerIds, attacker);
      expect([route, res.status]).toEqual([route, 200]);
      for (const id of Object.values(victimIds)) expect(res.text).not.toContain(id);
    }
  });
});

test('nobody gets in without signing in', async () => {
  for (const route of Object.keys(ORGANIZATION_ROUTES)) {
    const res = await send(route, victimIds, null);
    expect([route, res.status]).toEqual([route, 401]);
  }
});
