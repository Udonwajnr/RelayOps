import { pageArgs } from '../../utils/pagination.js';

const SUMMARY = {
  id: true,
  name: true,
  description: true,
  status: true,
  revision: true,
  publishedVersion: true,
  publishedRevision: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
};
const DETAIL = { ...SUMMARY, draftDefinition: true };

export const workflowsRepository = {
  create: (db, data) => db.workflow.create({ data, select: DETAIL }),
  list: (db, organizationId, { status, ...page }) => {
    const { afterId, take } = pageArgs(page);
    return db.workflow.findMany({
      where: { organizationId, status, id: afterId, deletedAt: null },
      select: SUMMARY,
      orderBy: { id: 'asc' },
      take,
    });
  },
  find: (db, organizationId, id) =>
    db.workflow.findUnique({ where: { id, organizationId, deletedAt: null }, select: DETAIL }),
  /** Makes changes to one workflow take turns. */
  lock: (db, organizationId, id) =>
    db.$queryRaw`SELECT id FROM workflows
      WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE`,
  /** Waits for a change in progress, and holds off the next one. Starts do not wait for each other. */
  lockForStart: (db, organizationId, id) =>
    db.$queryRaw`SELECT id FROM workflows
      WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR SHARE`,
  update: (db, organizationId, id, data) =>
    db.workflow.update({ where: { id, organizationId }, data, select: DETAIL }),

  createVersion: (db, data) => db.workflowVersion.create({ data }),
  findVersion: (db, organizationId, workflowId, version) =>
    db.workflowVersion.findUnique({
      where: { organizationId, workflowId_version: { workflowId, version } },
    }),

  /** Active workflows that this webhook starts. */
  listForWebhook: (db, organizationId, webhookEndpointId) =>
    db.workflow.findMany({
      where: { organizationId, webhookEndpointId, status: 'ACTIVE', deletedAt: null },
      select: { id: true },
      orderBy: { id: 'asc' },
    }),
  /** Keeps the row, and so its ID in BullMQ, when only the timing changes. */
  saveSchedule: (db, { organizationId, workflowId, pattern, timezone }) =>
    db.workflowSchedule.upsert({
      where: { organizationId_workflowId: { organizationId, workflowId } },
      create: { organizationId, workflowId, pattern, timezone },
      update: { pattern, timezone },
    }),
  deleteSchedule: (db, organizationId, workflowId) =>
    db.workflowSchedule.deleteMany({ where: { organizationId, workflowId } }),
  scheduleExists: async (db, organizationId, id) =>
    (await db.workflowSchedule.count({ where: { id, organizationId } })) === 1,

  findIntegrationIds: async (db, organizationId, ids) => {
    const rows = await db.integration.findMany({
      where: { organizationId, id: { in: ids }, deletedAt: null },
      select: { id: true },
    });
    return new Set(rows.map(({ id }) => id));
  },
  webhookExists: async (db, organizationId, id) =>
    (await db.webhookEndpoint.count({
      where: { id, organizationId, integration: { deletedAt: null } },
    })) === 1,
};
