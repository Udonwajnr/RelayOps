import { Router } from 'express';
import { organizationAccess, queryOrganizationAccess } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { pageQuery } from '../../utils/pagination.js';
import { integrationParams } from '../integrations/integrations.schemas.js';
import { createJobController } from './jobs.controller.js';
import {
  createScheduleSchema,
  jobListQuery,
  jobParams,
  organizationQuery,
  scheduleParams,
} from './jobs.schemas.js';

/** Mounted at /jobs. Expects an authenticated request. */
export function jobsRouter({ organizationService, jobService }) {
  const router = Router();
  const controller = createJobController({ jobService });
  const access = queryOrganizationAccess(organizationService);
  const one = { params: jobParams, query: organizationQuery };

  router.get('/', access('job:read', { query: jobListQuery }), controller.list);
  router.get('/:jobId', access('job:read', one), controller.get);
  router.post('/:jobId/cancel', access('job:manage', one), controller.cancel);
  return router;
}

/** Mounted at /queues. Expects an authenticated request. */
export function queuesRouter({ organizationService, jobService }) {
  const router = Router();
  const controller = createJobController({ jobService });
  const access = queryOrganizationAccess(organizationService);
  router.get('/health', access('job:read', { query: organizationQuery }), controller.health);
  return router;
}

/** Mounted at /organizations. Expects an authenticated request. */
export function schedulesRouter({ organizationService, scheduleService }) {
  const router = Router();
  const controller = createJobController({ scheduleService });
  const access = organizationAccess(organizationService);

  router.post(
    '/:organizationId/integrations/:integrationId/schedules',
    access('integration:execute', integrationParams),
    validate({ body: createScheduleSchema }),
    controller.createSchedule,
  );
  router.get(
    '/:organizationId/schedules',
    access('job:read'),
    validate({ query: pageQuery }),
    controller.listSchedules,
  );
  router.delete(
    '/:organizationId/schedules/:scheduleId',
    access('job:manage', scheduleParams),
    controller.removeSchedule,
  );
  return router;
}
