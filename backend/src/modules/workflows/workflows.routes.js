import { Router } from 'express';
import { queryOrganizationAccess } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { createWorkflowController } from './workflows.controller.js';
import {
  createWorkflowSchema,
  duplicateWorkflowSchema,
  executeHeaders,
  executeWorkflowSchema,
  organizationQuery,
  publishWorkflowSchema,
  updateWorkflowSchema,
  workflowExecutionListQuery,
  workflowExecutionParams,
  workflowListQuery,
  workflowParams,
} from './workflows.schemas.js';

/** Mounted at /workflows. Expects an authenticated request. */
export function workflowsRouter({ services, rateLimiter, config }) {
  const router = Router();
  const controller = createWorkflowController(services);
  const access = queryOrganizationAccess(services.organizationService);
  const manage = access('workflow:manage', { params: workflowParams, query: organizationQuery });
  const executionLimit = rateLimiter({
    name: 'workflow-execution',
    ...config.executionRateLimit,
    key: (req) => req.validated.query.organizationId,
  });

  router.post(
    '/',
    access('workflow:manage', { query: organizationQuery }),
    validate({ body: createWorkflowSchema }),
    controller.create,
  );
  router.get('/', access('workflow:read', { query: workflowListQuery }), controller.list);
  router.get(
    '/:workflowId',
    access('workflow:read', { params: workflowParams, query: organizationQuery }),
    controller.get,
  );
  router.patch('/:workflowId', manage, validate({ body: updateWorkflowSchema }), controller.update);
  router.delete('/:workflowId', manage, controller.remove);

  router.post(
    '/:workflowId/duplicate',
    manage,
    validate({ body: duplicateWorkflowSchema }),
    controller.duplicate,
  );
  router.post(
    '/:workflowId/publish',
    manage,
    validate({ body: publishWorkflowSchema }),
    controller.publish,
  );
  router.post('/:workflowId/activate', manage, controller.activate);
  router.post('/:workflowId/deactivate', manage, controller.deactivate);

  router.post(
    '/:workflowId/execute',
    access('workflow:execute', { params: workflowParams, query: organizationQuery }),
    executionLimit,
    validate({ body: executeWorkflowSchema, headers: executeHeaders }),
    controller.execute,
  );
  router.get(
    '/:workflowId/executions',
    access('workflow:read', { params: workflowParams, query: workflowExecutionListQuery }),
    controller.listExecutions,
  );

  return router;
}

/** Mounted at /workflow-executions. Expects an authenticated request. */
export function workflowExecutionsRouter({ organizationService, workflowExecutionService }) {
  const router = Router();
  const controller = createWorkflowController({ workflowExecutionService });
  const access = queryOrganizationAccess(organizationService);
  const one = { params: workflowExecutionParams, query: organizationQuery };

  router.get('/:executionId', access('workflow:read', one), controller.getExecution);
  router.post('/:executionId/cancel', access('workflow:execute', one), controller.cancelExecution);
  return router;
}
