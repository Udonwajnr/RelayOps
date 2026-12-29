import { createServer } from 'node:http';
import { createTokenCheck } from '../utils/bearer-token.js';

/**
 * Serves /metrics, /health/live and /health/ready on a port of its own, so that
 * metrics are never reachable through the public one. The worker, which has no
 * other HTTP server, uses it as well.
 */
export function createOpsServer({ metrics, readiness, token, logger }) {
  const isAllowed = token ? createTokenCheck(token) : () => true;

  const status = (code, value) => ({ code, type: 'application/json', body: JSON.stringify({ data: { status: value } }) });
  const routes = {
    '/health/live': () => status(200, 'ok'),
    '/health/ready': async () =>
      (await readiness.isReady()) ? status(200, 'ready') : status(503, 'not_ready'),
    '/metrics': async (req) =>
      isAllowed(req)
        ? { code: 200, type: metrics.registry.contentType, body: await metrics.render() }
        : { ...status(401, 'unauthorized'), headers: { 'WWW-Authenticate': 'Bearer' } },
  };

  const server = createServer(async (req, res) => {
    let answer;
    try {
      const route = req.method === 'GET' && routes[req.url.split('?')[0]];
      answer = route ? await route(req) : status(404, 'not_found');
    } catch (err) {
      logger.error({ err }, 'Metrics request failed');
      answer = status(500, 'error');
    }
    res.writeHead(answer.code, {
      'Content-Type': answer.type,
      'Cache-Control': 'no-store',
      ...answer.headers,
    });
    res.end(answer.body);
  });
  // Monitoring must not stop the service it watches. A process that cannot be
  // scraped shows up in Prometheus as down.
  server.on('error', (err) => logger.error({ err }, 'Metrics server failed: this process is not monitored'));
  server.on('listening', () => {
    const { address, port } = server.address();
    logger.info({ address, port }, 'Metrics server listening');
  });

  return {
    server,
    start: ({ host, port }) => server.listen(port, host),
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
