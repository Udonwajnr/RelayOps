import { idsIn, pageArgs } from '../../utils/pagination.js';

// Ciphertext is left out, so ordinary reads cannot leak it.
const WITH_CREDENTIAL_INFO = {
  credential: { select: { expiresAt: true, updatedAt: true } },
};

export const integrationsRepository = {
  listConnectors: (db) => db.connector.findMany({ where: { enabled: true } }),
  isConnectorEnabled: async (db, key) =>
    (await db.connector.count({ where: { key, enabled: true } })) === 1,

  create: (db, data) => db.integration.create({ data, include: WITH_CREDENTIAL_INFO }),
  list: (db, organizationId, page) => {
    const { afterId, take } = pageArgs(page);
    return db.integration.findMany({
      where: { organizationId, id: afterId, deletedAt: null },
      include: WITH_CREDENTIAL_INFO,
      orderBy: { id: 'asc' },
      take,
    });
  },
  find: (db, organizationId, id) =>
    db.integration.findUnique({
      where: { id, organizationId, deletedAt: null },
      include: WITH_CREDENTIAL_INFO,
    }),
  /** Includes the encrypted credentials. Only for sending a request. */
  findForExecution: (db, organizationId, id) =>
    db.integration.findUnique({
      where: { id, organizationId, deletedAt: null },
      include: { credential: true, connector: { select: { enabled: true } } },
    }),
  /** Makes changes to one integration and its credentials take turns. */
  lock: (db, organizationId, id) =>
    db.$queryRaw`SELECT id FROM integrations
      WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE`,
  update: (db, organizationId, id, data) =>
    db.integration.update({
      where: { id, organizationId, deletedAt: null },
      data,
      include: WITH_CREDENTIAL_INFO,
    }),
  /** Does nothing if the integration was deleted while the test was running. */
  recordTest: (db, organizationId, id, connectionStatus) =>
    db.integration.updateMany({
      where: { id, organizationId, deletedAt: null },
      data: { connectionStatus, lastTestedAt: new Date() },
    }),

  saveCredential: (db, organizationId, integrationId, data) =>
    db.integrationCredential.upsert({
      where: { organizationId_integrationId: { organizationId, integrationId } },
      create: { organizationId, integrationId, ...data },
      update: data,
    }),
  deleteSchedules: (db, organizationId, integrationId) =>
    db.jobSchedule.deleteMany({ where: { organizationId, integrationId } }),
  deleteCredential: (db, organizationId, integrationId) =>
    db.integrationCredential.deleteMany({ where: { organizationId, integrationId } }),

  createExecution: (db, data) => db.integrationExecution.create({ data }),
  finishExecution: (db, organizationId, id, data) =>
    db.integrationExecution.update({ where: { id, organizationId }, data }),
  findExecution: (db, organizationId, id) =>
    db.integrationExecution.findUnique({ where: { id, organizationId } }),
  findExecutionByKey: (db, organizationId, idempotencyKey) =>
    db.integrationExecution.findUnique({
      where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
    }),
  listExecutions: async (db, organizationId, { integrationId, status, ...page }) => {
    const { beforeId, take } = pageArgs(page);
    const id = status
      ? idsIn(await db.$queryRaw`
          SELECT id FROM integration_execution_ids(${organizationId}::uuid,
            ${status}::"ExecutionStatus", ${integrationId ?? null}::uuid,
            ${page.cursor ?? null}::uuid, ${take}::integer) AS id`)
      : beforeId;
    return db.integrationExecution.findMany({
      where: { organizationId, integrationId, id },
      orderBy: { id: 'desc' },
      take,
    });
  },
};
