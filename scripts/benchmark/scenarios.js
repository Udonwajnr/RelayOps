// k6 script. Every virtual user works for one of 20 organizations with its own
// account, so tenant checks, locks and caches behave as with real customers.
/* global __ENV, open */
import crypto from 'k6/crypto';
import exec from 'k6/execution';
import http from 'k6/http';
import { check } from 'k6';

const API = 'http://api:4000';
const organizations = JSON.parse(open('/data/fixtures.json'));
const { SCENARIO, DURATION = '15s', VUS = '10', RATE = '40' } = __ENV;

const mine = () => organizations[exec.vu.idInTest % organizations.length];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const params = (org, name) => ({
  headers: { authorization: `Bearer ${org.token}`, 'content-type': 'application/json' },
  tags: { name },
});
const expect = (res, status) => check(res, { [`status ${status}`]: (r) => r.status === status });
const get = (org, name, path) => expect(http.get(`${API}/api/v1${path}`, params(org, name)), 200);
const post = (org, name, path, body, status) =>
  expect(http.post(`${API}/api/v1${path}`, JSON.stringify(body), params(org, name)), status);

const scenarios = {
  login(org) {
    const body = JSON.stringify({ email: org.email, password: org.password });
    const headers = { 'content-type': 'application/json' };
    expect(http.post(`${API}/api/v1/auth/login`, body, { headers, tags: { name: 'login' } }), 200);
  },
  organizations(org) {
    get(org, 'list organizations', '/organizations');
    get(org, 'get organization', `/organizations/${org.id}`);
    get(org, 'list members', `/organizations/${org.id}/members`);
  },
  integrations(org) {
    get(org, 'list integrations', `/organizations/${org.id}/integrations`);
    get(org, 'get integration', `/organizations/${org.id}/integrations/${org.integrationId}`);
    get(org, 'list executions', `/organizations/${org.id}/executions?limit=25`);
    get(org, 'list failed executions', `/organizations/${org.id}/executions?status=FAILED`);
  },
  jobs(org) {
    const id = `organizationId=${org.id}`;
    get(org, 'list jobs', `/jobs?${id}`);
    get(org, 'list failed jobs', `/jobs?${id}&status=FAILED`);
    get(org, 'list jobs by queue', `/jobs?${id}&queue=webhook-deliveries`);
    get(org, 'queue health', `/queues/health?${id}`);
  },
  // What the overview page of the frontend asks for
  dashboard(org) {
    const id = `organizationId=${org.id}`;
    const options = params(org, 'dashboard');
    const url = (path) => ['GET', `${API}/api/v1${path}`, null, options];
    http.batch([
      url(`/workflows?${id}`),
      url(`/organizations/${org.id}/integrations`),
      ...org.workflows.map((workflow) => url(`/workflows/${workflow}/executions?${id}&limit=100`)),
    ]).forEach((res) => expect(res, 200));
  },
  execute(org) {
    post(org, 'execute integration', `/organizations/${org.id}/integrations/${org.integrationId}/execute`,
      { method: 'GET', path: '/items' }, 201);
  },
  webhook(org) {
    const id = `${SCENARIO}-${exec.vu.idInTest}-${Date.now()}-${exec.scenario.iterationInTest}`;
    const body = JSON.stringify({ id, total: 50 + Math.floor(Math.random() * 100) });
    const headers = { 'content-type': 'application/json', 'x-signature': crypto.hmac('sha256', org.secret, body, 'hex') };
    expect(http.post(`${API}${org.hook}`, body, { headers, tags: { name: 'webhook' } }), 202);
  },
  workflow(org) {
    post(org, 'start workflow', `/workflows/${pick(org.workflows.slice(1))}/execute?organizationId=${org.id}`,
      { input: { total: 150 } }, 202);
  },
};

const reads = ['organizations', 'integrations', 'jobs', 'dashboard'];
function mixed(org) {
  const roll = Math.random();
  if (roll < 0.02) return scenarios.login(org);
  if (roll < 0.1) return scenarios.webhook(org);
  if (roll < 0.15) return scenarios.workflow(org);
  if (roll < 0.2) return scenarios.execute(org);
  return get(org, 'read', pick([
    `/organizations/${org.id}/integrations`,
    `/organizations/${org.id}/executions`,
    `/jobs?organizationId=${org.id}`,
    `/workflows?organizationId=${org.id}`,
  ]));
}

const closed = { executor: 'constant-vus', vus: Number(VUS), duration: DURATION };
// A fixed rate shows latency at a known load. The others show the maximum.
const open_ = { executor: 'constant-arrival-rate', rate: Number(RATE), timeUnit: '1s', duration: DURATION,
  preAllocatedVUs: 40, maxVUs: 200 };

export const options = {
  scenarios: { main: SCENARIO === 'mixed' || __ENV.ARRIVAL ? open_ : closed },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
  discardResponseBodies: true,
};

export default function run() {
  const org = mine();
  if (SCENARIO === 'mixed') mixed(org);
  else if (SCENARIO === 'reads') scenarios[pick(reads)](org);
  else scenarios[SCENARIO](org);
}

export function handleSummary({ metrics }) {
  const { values } = metrics.http_req_duration;
  const summary = {
    requests: metrics.http_reqs.values.count,
    requestsPerSecond: metrics.http_reqs.values.rate,
    errorRate: 1 - metrics.checks.values.rate,
    dropped: metrics.dropped_iterations ? metrics.dropped_iterations.values.count : 0,
    ms: { average: values.avg, median: values.med, p95: values['p(95)'], p99: values['p(99)'], max: values.max },
  };
  return { [`/data/summary.json`]: JSON.stringify(summary) };
}
