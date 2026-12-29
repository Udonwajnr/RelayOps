import { setTimeout as sleep } from 'node:timers/promises';

// Reserved for documentation, so it is never a real client.
const SPOOFED_ADDRESS = '203.0.113.7';

const get = (url, options) =>
  fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000), ...options });

async function expectStatus(url, expected, options) {
  const { status } = await get(url, options);
  if (![expected].flat().includes(status)) throw new Error(`answered ${status} instead of ${expected}`);
}

/** Each check passes or throws the reason. None changes any data. */
export function createChecks({ apiUrl, frontendUrl, token, version, withFrontend = false }) {
  let details;
  const checks = {
    'API is alive': () => expectStatus(`${apiUrl}/health/live`, 200),
    'API is ready (PostgreSQL)': () => expectStatus(`${apiUrl}/health/ready`, 200),
    'Details need the token': () => expectStatus(`${apiUrl}/health/details`, 401),
    'Expected version is running': async () => {
      // Pretends to be someone else, which the API must not believe.
      const headers = { authorization: `Bearer ${token}`, 'x-forwarded-for': SPOOFED_ADDRESS };
      const res = await get(`${apiUrl}/health/details`, { headers });
      if (res.status !== 200) throw new Error(`answered ${res.status}: does METRICS_TOKEN match?`);
      details = (await res.json()).data;
      if (version && details.version !== version) throw new Error(`${details.version} is running, not ${version}`);
    },
    'Redis is connected': () => {
      if (details.dependencies.redis !== true) throw new Error('the API cannot reach Redis');
    },
    'Every queue has a worker': () => {
      if (!details.workers) throw new Error('workers cannot be counted');
      const idle = Object.keys(details.workers).filter((queue) => details.workers[queue] === 0);
      if (idle.length > 0) throw new Error(`no worker for ${idle.join(', ')}`);
    },
    'Metrics are collected': () => {
      if (details.metrics !== 'available') throw new Error(`metrics are ${details.metrics}`);
    },
    'Metrics are not public': () => expectStatus(`${apiUrl}/metrics`, 404),
    'Client addresses cannot be faked': () => {
      if (details.clientAddress === SPOOFED_ADDRESS) throw new Error('TRUST_PROXY_HOPS is too high');
    },
    'The frontend may call the API': async () => {
      const headers = { origin: frontendUrl, 'access-control-request-method': 'POST' };
      const res = await get(`${apiUrl}/api/v1/auth/login`, { method: 'OPTIONS', headers });
      if (res.headers.get('access-control-allow-origin') !== frontendUrl) {
        throw new Error('FRONTEND_URL of the API is not the address of the frontend');
      }
    },
  };
  if (withFrontend) {
    checks['Frontend answers'] = () => expectStatus(`${frontendUrl}/login`, 200);
  }
  return { checks, details: () => details };
}

/**
 * Runs all checks until they pass together or time is up. Old instances still
 * answer for a moment after a deploy, and workers need some seconds to register.
 */
export async function verifyDeployment({ log = console.log, timeoutMs = 180_000, pollMs = 5000, ...options }) {
  const { checks, details } = createChecks(options);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const problems = new Map();
    for (const [name, check] of Object.entries(checks)) {
      try {
        await check();
      } catch (err) {
        // Checks that build on the details fail with them.
        problems.set(name, details() || !(err instanceof TypeError) || err.cause
          ? `${err.message}${err.cause?.code ? ` (${err.cause.code})` : ''}`
          : 'unknown without the details');
      }
    }
    if (problems.size === 0 || Date.now() + pollMs > deadline) {
      for (const name of Object.keys(checks)) {
        log(problems.has(name) ? `FAILED  ${name}: ${problems.get(name)}` : `ok      ${name}`);
      }
      if (details()) log(`The API sees this client as ${details().clientAddress}`);
      return problems.size === 0;
    }
    await sleep(pollMs);
  }
}
