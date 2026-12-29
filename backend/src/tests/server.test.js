import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { OWNER_URL, testEnv } from './helpers/test-env.js';

const entryPoint = fileURLToPath(new URL('../server.js', import.meta.url));
const children = [];

/** Runs the real entry point. The cwd keeps a developer's .env out of the test. */
function startServer(env) {
  const child = spawn(process.execPath, [entryPoint], {
    cwd: tmpdir(),
    env: { PATH: process.env.PATH, ...testEnv, ...env },
  });
  children.push(child);
  const lines = createInterface({ input: child.stdout });
  return { child, firstLog: once(lines, 'line').then(([line]) => JSON.parse(line)) };
}

afterEach(() => {
  for (const child of children.splice(0)) child.kill('SIGKILL');
});

describe('server process', () => {
  test('serves /health and exits cleanly on SIGTERM', async () => {
    const { child, firstLog } = startServer({ PORT: '0' });
    const { port, msg } = await firstLog;
    expect(msg).toBe('HTTP server listening');

    const res = await fetch(`http://localhost:${port}/health`);
    expect(res.status).toBe(200);
    await res.json();

    child.kill('SIGTERM');
    const [code] = await once(child, 'exit');
    expect(code).toBe(0);
  });

  test('serves metrics on a separate local port, protected by the token', async () => {
    const { child, firstLog } = startServer({ PORT: '0', METRICS_TOKEN: 'a-token-for-the-scraper' });
    const lines = createInterface({ input: child.stdout });
    const opsLog = new Promise((resolve) => {
      lines.on('line', (line) => line.includes('Metrics server listening') && resolve(JSON.parse(line)));
    });
    const { port: apiPort } = await firstLog;
    const { port, address } = await opsLog;
    expect(address).toBe('127.0.0.1');
    expect((await fetch(`http://localhost:${apiPort}/metrics`)).status).toBe(404);
    expect((await fetch(`http://localhost:${apiPort}/health/ready`)).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${port}/metrics`)).status).toBe(401);
    const headers = { authorization: 'Bearer a-token-for-the-scraper' };
    const text = await (await fetch(`http://127.0.0.1:${port}/metrics`, { headers })).text();
    expect(text).toContain('relayops_dependency_up{dependency="postgresql"} 1');
    expect(text).toContain('relayops_db_pool_max_connections 10');
    expect(text).toContain('relayops_workflow_executions_unfinished{status="RUNNING"}');
    expect(text).not.toMatch(/postgres(ql)?:\/\/|password/);
    child.kill('SIGTERM');
    expect(await once(child, 'exit')).toEqual([0, null]);
  });

  test('refuses to start with invalid configuration', async () => {
    const { child, firstLog } = startServer({ PORT: 'abc' });
    const [[code], log] = await Promise.all([once(child, 'exit'), firstLog]);
    expect(code).toBe(1);
    expect(log.msg).toMatch(/^Invalid environment configuration: PORT/);
  });

  test('refuses to start with a database user that bypasses row-level security', async () => {
    const { child, firstLog } = startServer({ PORT: '0', DATABASE_URL: OWNER_URL });
    const [[code], log] = await Promise.all([once(child, 'exit'), firstLog]);
    expect(code).toBe(1);
    expect(log.msg).toBe('Database check failed');
  });

  test('exits with an error when the port is in use', async () => {
    const blocker = createServer().listen(0);
    await once(blocker, 'listening');
    try {
      const { child, firstLog } = startServer({ PORT: String(blocker.address().port) });
      const [[code], log] = await Promise.all([once(child, 'exit'), firstLog]);
      expect(code).toBe(1);
      expect(log.err.code).toBe('EADDRINUSE');
    } finally {
      blocker.close();
    }
  });
});
