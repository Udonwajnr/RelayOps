import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { deployBackend } from './backend.js';
import { loadTarget } from './config.js';
import { createRenderClient } from './render-client.js';
import { verifyDeployment } from './verify.js';

const servers = [];
after(() => servers.forEach((server) => { server.close(); server.closeAllConnections(); }));

async function listen(handler) {
  const server = createServer(handler);
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

const TOKEN = 'token-of-the-test';
const KEY = 'render-key-of-the-test';
const FRONTEND = 'https://app.example.com';

/** Behaves like Render's deploy API, with an API service that reports what is live. */
async function createPlatform({ outcome = () => 'live', queued = false, health = {} } = {}) {
  const services = { wrk: [], api: [] };
  const calls = [];
  const live = (id) => services[id].find((deploy) => deploy.status === 'live');
  const add = (id, image, status = 'update_in_progress') => {
    const deploy = { id: `dep-${id}-${services[id].length + 1}`, image, status };
    services[id].unshift(deploy);
    return deploy;
  };
  const settle = (id, deploy) => {
    if (deploy.status !== 'update_in_progress') return;
    const status = outcome(id, deploy.image);
    if (status === 'live' && live(id)) live(id).status = 'deactivated';
    deploy.status = status;
  };

  const renderUrl = await listen(async (req, res) => {
    const answer = (code, body) => { res.writeHead(code); res.end(body && JSON.stringify(body)); };
    if (req.headers.authorization !== `Bearer ${KEY}`) return answer(401);
    let body = '';
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url, 'http://x');
    const [, , id, , deployId] = url.pathname.split('/');
    if (req.method === 'GET' && deployId) {
      const deploy = services[id].find((entry) => entry.id === deployId);
      settle(id, deploy);
      return answer(200, deploy);
    }
    if (req.method === 'GET') {
      const found = services[id].filter((d) => !url.searchParams.has('status') || d.status === 'live');
      return answer(200, found.slice(0, 1).map((deploy) => ({ deploy })));
    }
    const input = JSON.parse(body);
    const image = input.imageUrl ?? services[id].find((d) => d.id === input.deployId).image;
    calls.push(`${input.deployId ? 'rollback' : 'deploy'} ${id} ${image}`);
    const deploy = add(id, image);
    return queued ? answer(202) : answer(201, deploy);
  });

  const apiUrl = await listen((req, res) => {
    const version = live('api')?.image;
    const state = { ready: true, redis: true, workers: 1, metrics: 'available', address: '198.51.100.1', cors: FRONTEND, publicMetrics: 404, ...health[version] };
    const answer = (code, body, headers) => { res.writeHead(code, headers); res.end(body && JSON.stringify(body)); };
    if (req.method === 'OPTIONS') return answer(204, null, { 'access-control-allow-origin': state.cors });
    if (req.url === '/health/live') return answer(200);
    if (req.url === '/health/ready') return answer(state.ready ? 200 : 503);
    if (req.url === '/metrics') return answer(state.publicMetrics);
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return answer(401);
    return answer(200, { data: {
      version,
      dependencies: { postgresql: true, redis: state.redis },
      workers: state.workers === null ? null : { executions: 1, workflows: state.workers },
      metrics: state.metrics,
      clientAddress: state.address === 'spoofed' ? req.headers['x-forwarded-for'] : state.address,
    } });
  });

  const log = [];
  const render = createRenderClient({ apiKey: KEY, baseUrl: renderUrl, pollMs: 5, timeoutMs: 2000 });
  return {
    add, calls, render, apiUrl, log,
    running: () => [live('wrk')?.image, live('api')?.image],
    deploy: () => deployBackend({
      render,
      target: { render: { workerServiceId: 'wrk', apiServiceId: 'api' } },
      images: { worker: 'v2', api: 'v2' },
      verification: { apiUrl, frontendUrl: FRONTEND, token: TOKEN, version: 'v2', timeoutMs: 60, pollMs: 10 },
      log: (line) => log.push(line),
    }),
    withPrevious() {
      add('wrk', 'v1', 'live');
      add('api', 'v1', 'live');
      return this;
    },
  };
}

test('deploys the worker before the API and accepts a healthy version', async () => {
  const platform = (await createPlatform()).withPrevious();
  assert.equal(await platform.deploy(), true);
  assert.deepEqual(platform.calls, ['deploy wrk v2', 'deploy api v2']);
  assert.deepEqual(platform.running(), ['v2', 'v2']);
});

test('finds a deploy that Render only queued', async () => {
  const platform = (await createPlatform({ queued: true })).withPrevious();
  assert.equal(await platform.deploy(), true);
  assert.deepEqual(platform.running(), ['v2', 'v2']);
});

test('returns the worker to the old version when the API does not start', async () => {
  const outcome = (id, image) => (id === 'api' && image === 'v2' ? 'update_failed' : 'live');
  const platform = (await createPlatform({ outcome })).withPrevious();
  assert.equal(await platform.deploy(), false);
  // Render kept the old API, so only the worker needs a rollback.
  assert.deepEqual(platform.calls, ['deploy wrk v2', 'deploy api v2', 'rollback wrk v1']);
  assert.deepEqual(platform.running(), ['v1', 'v1']);
});

test('does not touch the API when the worker does not start', async () => {
  const platform = (await createPlatform({ outcome: (id, image) => (image === 'v2' ? 'update_failed' : 'live') })).withPrevious();
  assert.equal(await platform.deploy(), false);
  assert.deepEqual(platform.calls, ['deploy wrk v2']);
});

const unhealthy = {
  'PostgreSQL is away': [{ ready: false }, /ready.*503/],
  'Redis is away': [{ redis: false }, /cannot reach Redis/],
  'a queue has no worker': [{ workers: 0 }, /no worker for workflows/],
  'workers cannot be counted': [{ workers: null }, /cannot be counted/],
  'metrics do not work': [{ metrics: 'unavailable' }, /metrics are unavailable/],
  'metrics are public': [{ publicMetrics: 200 }, /not public.*200/],
  'client addresses can be faked': [{ address: 'spoofed' }, /TRUST_PROXY_HOPS is too high/],
  'the API expects another frontend': [{ cors: 'https://other.example' }, /FRONTEND_URL/],
};
for (const [name, [state, reason]] of Object.entries(unhealthy)) {
  test(`rolls back, API first, when ${name}`, async () => {
    const platform = (await createPlatform({ health: { v2: state } })).withPrevious();
    assert.equal(await platform.deploy(), false);
    assert.match(platform.log.join('\n'), reason);
    assert.deepEqual(platform.calls.slice(2), ['rollback api v1', 'rollback wrk v1']);
    assert.deepEqual(platform.running(), ['v1', 'v1']);
    assert.doesNotMatch(platform.log.join('\n'), new RegExp(`${TOKEN}|${KEY}`));
  });
}

test('says so when there is nothing to roll back to, or a rollback fails', async () => {
  const first = await createPlatform({ health: { v2: { redis: false } } });
  assert.equal(await first.deploy(), false);
  assert.match(first.log.join('\n'), /no earlier deploy[^]*ROLLBACK INCOMPLETE/);

  let isUpdated = false;
  const outcome = (id, image) => {
    if (image === 'v2') isUpdated = true;
    return image === 'v1' && isUpdated && id === 'api' ? 'update_failed' : 'live';
  };
  const stuck = (await createPlatform({ outcome, health: { v2: { redis: false } } })).withPrevious();
  assert.equal(await stuck.deploy(), false);
  assert.match(stuck.log.join('\n'), /api: rollback failed[^]*worker: rolled back[^]*ROLLBACK INCOMPLETE/);
});

test('a wrong key or an unreachable API fails without a deploy or a leak', async () => {
  const platform = await createPlatform();
  const url = await listen((req, res) => { res.writeHead(401); res.end(); });
  const render = createRenderClient({ apiKey: 'secret-key', baseUrl: url });
  await assert.rejects(render.liveDeploy('api'), (err) => /401/.test(err.message) && !err.message.includes('secret-key'));
  assert.deepEqual(platform.calls, []);
  const log = [];
  const closed = createServer().listen(0, '127.0.0.1');
  await once(closed, 'listening');
  const { port } = closed.address();
  await new Promise((resolve) => { closed.close(resolve); });
  const options = { apiUrl: `http://127.0.0.1:${port}`, frontendUrl: FRONTEND, token: TOKEN, timeoutMs: 20, pollMs: 10 };
  assert.equal(await verifyDeployment({ ...options, log: (line) => log.push(line) }), false);
  assert.match(log.join('\n'), /FAILED {2}API is alive: fetch failed \(ECONNREFUSED\)/);
  assert.match(log.join('\n'), /FAILED {2}Redis is connected: unknown without the details/);
});

test('refuses incomplete or unencrypted targets', async () => {
  const directory = pathToFileURL(`${await mkdtemp(join(tmpdir(), 'relayops-'))}/`);
  const complete = { enabled: true, apiUrl: 'https://api.example.com/', frontendUrl: FRONTEND, render: { apiServiceId: 'srv-1', workerServiceId: 'srv-2' } };
  const load = async (change) => {
    await writeFile(new URL('t.json', directory), JSON.stringify({ ...complete, ...change }));
    return loadTarget('t', directory);
  };
  assert.equal((await load()).apiUrl, 'https://api.example.com');
  await assert.rejects(load({ enabled: false }), /not enabled/);
  await assert.rejects(load({ apiUrl: 'http://api.example.com' }), /https/);
  await assert.rejects(load({ render: { apiServiceId: 'srv-1' } }), /workerServiceId/);
  await assert.rejects(loadTarget('../x', directory), /Name the environment/);
});
