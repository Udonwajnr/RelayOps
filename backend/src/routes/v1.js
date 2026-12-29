import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authRouter } from '../modules/auth/auth.routes.js';
import { connectorsRouter, integrationsRouter } from '../modules/integrations/integrations.routes.js';
import { jobsRouter, queuesRouter, schedulesRouter } from '../modules/jobs/jobs.routes.js';
import { invitationsRouter } from '../modules/organizations/invitations.routes.js';
import { organizationsRouter } from '../modules/organizations/organizations.routes.js';
import { workflowExecutionsRouter, workflowsRouter } from '../modules/workflows/workflows.routes.js';
import { webhooksRouter } from '../modules/webhooks/webhooks.routes.js';

/** Mounts every v1 feature module. */
export function v1Router({ config, services, rateLimiter }) {
  const router = Router();
  const { authService } = services;
  const requireUser = authenticate(authService);

  router.get('/', (req, res) => {
    res.json({ data: { name: 'RelayOps API', version: 'v1' } });
  });

  router.use('/auth', authRouter({ authService, config, rateLimiter }));
  router.use('/connectors', requireUser, connectorsRouter(services));
  router.use(
    '/organizations',
    requireUser,
    organizationsRouter(services),
    integrationsRouter({ services, rateLimiter, config }),
    webhooksRouter({ services }),
    schedulesRouter(services),
  );
  router.use('/jobs', requireUser, jobsRouter(services));
  router.use('/workflows', requireUser, workflowsRouter({ services, rateLimiter, config }));
  router.use('/workflow-executions', requireUser, workflowExecutionsRouter(services));
  router.use('/queues', requireUser, queuesRouter(services));
  router.use('/invitations', requireUser, invitationsRouter(services));

  return router;
}
