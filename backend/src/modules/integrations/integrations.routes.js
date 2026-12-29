import { Router } from 'express';
import { organizationAccess } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { pageQuery } from '../../utils/pagination.js';
import { createJobSchema } from '../jobs/jobs.schemas.js';
import { createIntegrationController } from './integrations.controller.js';
import {
  createIntegrationSchema,
  credentialsSchema,
  executeHeaders,
  executeSchema,
  executionListQuery,
  executionParams,
  integrationParams,
  updateIntegrationSchema,
} from './integrations.schemas.js';

export function connectorsRouter({ integrationService }) {
  const router = Router();
  router.get('/', createIntegrationController({ integrationService }).listConnectors);
  return router;
}

/** Mounted at /organizations. Expects an authenticated request. */
export function integrationsRouter({ services, rateLimiter, config }) {
  const { organizationService, integrationService, executionService } = services;
  const router = Router();
  const controller = createIntegrationController({ integrationService, executionService });
  const access = organizationAccess(organizationService);
  // Protects other organizations and the services being called.
  const executionLimit = rateLimiter({
    name: 'execution',
    ...config.executionRateLimit,
    key: (req) => req.validated.params.organizationId,
  });

  const collection = '/:organizationId/integrations';
  const item = `${collection}/:integrationId`;

  router.post(
    collection,
    access('integration:manage'),
    validate({ body: createIntegrationSchema }),
    controller.create,
  );
  router.get(
    collection,
    access('integration:read'),
    validate({ query: pageQuery }),
    controller.list,
  );
  router.get(item, access('integration:read', integrationParams), controller.get);
  router.patch(
    item,
    access('integration:manage', integrationParams),
    validate({ body: updateIntegrationSchema }),
    controller.update,
  );
  router.delete(item, access('integration:manage', integrationParams), controller.remove);

  router.put(
    `${item}/credentials`,
    access('integration:manage', integrationParams),
    validate({ body: credentialsSchema }),
    controller.setCredentials,
  );
  router.delete(
    `${item}/credentials`,
    access('integration:manage', integrationParams),
    controller.revokeCredentials,
  );

  router.post(
    `${item}/test`,
    access('integration:execute', integrationParams),
    executionLimit,
    controller.test,
  );
  router.post(
    `${item}/execute`,
    access('integration:execute', integrationParams),
    executionLimit,
    validate({ body: executeSchema, headers: executeHeaders }),
    controller.execute,
  );
  // The same request, run by a worker. Shares the limit.
  router.post(
    `${item}/jobs`,
    access('integration:execute', integrationParams),
    executionLimit,
    validate({ body: createJobSchema, headers: executeHeaders }),
    controller.enqueue,
  );

  router.get(
    '/:organizationId/executions',
    access('integration:read'),
    validate({ query: executionListQuery }),
    controller.listExecutions,
  );
  router.get(
    '/:organizationId/executions/:executionId',
    access('integration:read', executionParams),
    controller.getExecution,
  );

  return router;
}
