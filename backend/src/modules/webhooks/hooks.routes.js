import express, { Router } from 'express';
import { hashToken } from '../../utils/secure-token.js';

/**
 * The public receiving endpoint. It must be mounted before any body parser,
 * because signatures cover the exact bytes that were sent.
 */
export function hooksRouter({ webhookService, rateLimiter, config }) {
  const router = Router();
  const limit = config.webhookRateLimit;

  router.post(
    '/:token',
    rateLimiter({ name: 'hooks-ip', ...limit }),
    rateLimiter({ name: 'hooks', ...limit, key: (req) => hashToken(req.params.token) }),
    express.raw({ type: () => true, limit: '1mb', inflate: false }),
    async (req, res) => {
      const { token } = req.params;
      // Without a body, Express leaves req.body undefined.
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const { headers, id: requestId } = req;
      const data = await webhookService.receive({ token, headers, body, requestId });
      res.status(202).json({ data });
    },
  );

  return router;
}
