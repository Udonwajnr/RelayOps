import { writeFile } from 'node:fs/promises';

const API = 'http://127.0.0.1:4100/api/v1';
const PASSWORD = 'benchmark password 1';
const ORGANIZATIONS = 20;
const WORKFLOWS = 6;

/** Everything is created through the API, as customers would. */
async function call(token, method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text).data : null;
}

async function createOrganization(n) {
  const email = `owner-${n}@benchmark.test`;
  const { accessToken: token } = await call(null, 'POST', '/auth/register', { email, password: PASSWORD, name: `Owner ${n}` });
  const { id } = await call(token, 'POST', '/organizations', { name: `Organization ${n}`, slug: `benchmark-${n}` });
  const base = `/organizations/${id}`;
  const query = `?organizationId=${id}`;
  const integration = await call(token, 'POST', `${base}/integrations`, {
    connector: 'rest',
    name: 'External service',
    config: { baseUrl: 'https://api.benchmark.test' },
  });
  await call(token, 'PUT', `${base}/integrations/${integration.id}/credentials`, { type: 'BEARER', token: 'benchmark-credential' });
  const webhook = await call(token, 'POST', `${base}/webhooks`, {
    integrationId: integration.id,
    name: 'Orders',
    verification: { strategy: 'hmac-body', signatureHeader: 'x-signature', eventId: { in: 'body', name: 'id' } },
  });
  const steps = [
    { id: 'large', type: 'condition', rules: [{ left: '{{trigger.body.total}}', operator: 'greater_than', right: 100 }],
      then: [{ id: 'load', type: 'http', integrationId: integration.id, request: { method: 'GET', path: '/items' } }] },
    { id: 'result', type: 'transform', output: { total: '{{trigger.body.total}}' } },
  ];
  const workflows = [];
  for (let i = 0; i < WORKFLOWS; i += 1) {
    const trigger = i === 0 ? { type: 'webhook', webhookId: webhook.id } : { type: 'manual' };
    const definition = { schemaVersion: 1, trigger, steps };
    const workflow = await call(token, 'POST', `/workflows${query}`, { name: `Workflow ${i}`, definition });
    await call(token, 'POST', `/workflows/${workflow.id}/publish${query}`);
    await call(token, 'POST', `/workflows/${workflow.id}/activate${query}`);
    workflows.push(workflow.id);
  }
  return { id, email, password: PASSWORD, token, integrationId: integration.id, workflows,
    hook: webhook.path, secret: webhook.signingSecret };
}

export async function createFixtures(file) {
  const organizations = [];
  for (let n = 1; n <= ORGANIZATIONS; n += 1) organizations.push(await createOrganization(n));
  await writeFile(file, JSON.stringify(organizations));
  return organizations.length;
}
