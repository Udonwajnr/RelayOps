/**
 * Container health check: `node scripts/healthcheck.js api|worker`.
 * Asks for liveness, not readiness: a container must not count as broken
 * because PostgreSQL or Redis is away.
 */
const { PORT = '4000', WORKER_METRICS_PORT = '9465', METRICS_HOST = '127.0.0.1' } = process.env;
const host = METRICS_HOST === '0.0.0.0' ? '127.0.0.1' : METRICS_HOST;
const urls = {
  api: `http://127.0.0.1:${PORT}/health/live`,
  worker: `http://${host}:${WORKER_METRICS_PORT}/health/live`,
};

try {
  const res = await fetch(urls[process.argv[2]], { signal: AbortSignal.timeout(3000) });
  process.exitCode = res.ok ? 0 : 1;
} catch (err) {
  console.error(err.cause?.code ?? err.message);
  process.exitCode = 1;
}
