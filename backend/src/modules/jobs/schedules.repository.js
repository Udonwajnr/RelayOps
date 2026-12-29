import { pageArgs } from '../../utils/pagination.js';

// The encrypted input is left out, so ordinary reads cannot leak it.
const FIELDS = {
  id: true,
  integrationId: true,
  name: true,
  pattern: true,
  timezone: true,
  createdById: true,
  createdAt: true,
};

export const schedulesRepository = {
  create: (db, data) => db.jobSchedule.create({ data, select: FIELDS }),
  setInput: (db, organizationId, id, data) =>
    db.jobSchedule.update({ where: { id, organizationId }, data, select: { id: true } }),
  count: (db, organizationId) => db.jobSchedule.count({ where: { organizationId } }),
  list: (db, organizationId, page) => {
    const { afterId, take } = pageArgs(page);
    return db.jobSchedule.findMany({
      where: { organizationId, id: afterId },
      select: FIELDS,
      orderBy: { id: 'asc' },
      take,
    });
  },
  /** Includes the encrypted input. Only for creating the next job. */
  findForRun: (db, organizationId, id) =>
    db.jobSchedule.findUnique({ where: { id, organizationId } }),
  remove: async (db, organizationId, id) =>
    (await db.jobSchedule.deleteMany({ where: { id, organizationId } })).count === 1,

  // Across organizations, through a database function. For the worker only.
  listAll: (db, { afterId, limit }) =>
    db.$queryRaw`
      SELECT id, organization_id AS "organizationId", pattern, timezone
      FROM list_job_schedules(${afterId}::uuid, ${limit}::integer)`,
  listAllForWorkflows: (db, { afterId, limit }) =>
    db.$queryRaw`
      SELECT id, organization_id AS "organizationId", workflow_id AS "workflowId", pattern, timezone
      FROM list_workflow_schedules(${afterId}::uuid, ${limit}::integer)`,
};
