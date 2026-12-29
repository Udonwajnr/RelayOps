import { Router } from 'express';
import { AppError } from '../../utils/app-error.js';
import { createTokenCheck } from '../../utils/bearer-token.js';

/** `details` and `token` belong together: without a token, details do not exist. */
export function healthRouter({ readiness, details, token }) {
  const router = Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Liveness only: it must not check dependencies, or a database outage would
  // make the orchestrator restart healthy processes.
  router.get(['/', '/live'], (req, res) => {
    res.json({ data: { status: 'ok', uptimeSeconds: Math.floor(process.uptime()) } });
  });

  // Public, so it does not say what is missing. Logs and metrics do.
  router.get('/ready', async (req, res) => {
    if (!(await readiness.isReady())) {
      throw new AppError(503, 'NOT_READY', 'The service cannot handle requests right now');
    }
    res.json({ data: { status: 'ready' } });
  });

  if (details && token) {
    const isAllowed = createTokenCheck(token);
    // For the check after a deployment, which runs outside the private network.
    router.get('/details', async (req, res) => {
      if (!isAllowed(req)) throw new AppError(401, 'UNAUTHENTICATED', 'A valid token is required');
      // The address shows whether TRUST_PROXY_HOPS fits the hosting platform.
      res.json({ data: { ...(await details()), clientAddress: req.ip } });
    });
  }

  return router;
}
