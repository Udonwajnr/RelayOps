import { pageArgs } from '../../utils/pagination.js';

// The secret is left out, so ordinary reads cannot leak it.
const ENDPOINT_FIELDS = {
  id: true,
  integrationId: true,
  name: true,
  verification: true,
  enabled: true,
  createdAt: true,
  updatedAt: true,
};
const EVENT_FIELDS = {
  id: true,
  status: true,
  failureReason: true,
  headers: true,
  receivedAt: true,
  processedAt: true,
};

export const webhooksRepository = {
  integrationExists: async (db, organizationId, id) =>
    (await db.integration.count({ where: { id, organizationId, deletedAt: null } })) === 1,

  create: (db, data) => db.webhookEndpoint.create({ data, select: ENDPOINT_FIELDS }),
  list: (db, organizationId, { integrationId, ...page }) => {
    const { afterId, take } = pageArgs(page);
    return db.webhookEndpoint.findMany({
      where: { organizationId, integrationId, id: afterId, integration: { deletedAt: null } },
      select: ENDPOINT_FIELDS,
      orderBy: { id: 'asc' },
      take,
    });
  },
  find: (db, organizationId, id) =>
    db.webhookEndpoint.findUnique({
      where: { id, organizationId, integration: { deletedAt: null } },
      select: { ...ENDPOINT_FIELDS, tokenHash: true },
    }),
  update: (db, organizationId, id, data) =>
    db.webhookEndpoint.update({ where: { id, organizationId }, data, select: ENDPOINT_FIELDS }),
  remove: async (db, organizationId, id) =>
    (await db.webhookEndpoint.deleteMany({ where: { id, organizationId } })).count === 1,

  /** The only lookup possible before the organization is known. */
  findOrganizationId: async (db, tokenHash) => {
    const [row] = await db.$queryRaw`
      SELECT find_webhook_organization(${tokenHash}) AS "organizationId"`;
    return row.organizationId;
  },
  /** Includes the encrypted secret. Only for verifying an incoming request. */
  findForReceiving: (db, organizationId, tokenHash) =>
    db.webhookEndpoint.findUnique({
      where: {
        tokenHash,
        organizationId,
        enabled: true,
        integration: { deletedAt: null, status: 'ACTIVE' },
      },
    }),

  /** Returns the event and whether it is new. Safe when duplicates arrive together. */
  recordEvent: async (db, data) => {
    const { count } = await db.webhookEvent.createMany({ data: [data], skipDuplicates: true });
    const { endpointId, dedupeKey } = data;
    const event = await db.webhookEvent.findUnique({
      where: { endpointId_dedupeKey: { endpointId, dedupeKey } },
      select: { id: true, status: true },
    });
    return { event, isNew: count === 1 };
  },
  recordDelivery: (db, data) => db.webhookDelivery.create({ data }),

  listEvents: (db, organizationId, endpointId, { status, ...page }) => {
    const { beforeId, take } = pageArgs(page);
    return db.webhookEvent.findMany({
      where: { organizationId, endpointId, status, id: beforeId },
      select: EVENT_FIELDS,
      orderBy: { id: 'desc' },
      take,
    });
  },
  findEvent: (db, organizationId, endpointId, id) =>
    db.webhookEvent.findUnique({
      where: { id, organizationId, endpointId },
      select: { ...EVENT_FIELDS, body: true },
    }),
  findEventForProcessing: (db, organizationId, id) =>
    db.webhookEvent.findUnique({
      where: { id, organizationId },
      select: { ...EVENT_FIELDS, endpointId: true, body: true },
    }),
  /** An event that already has a final status keeps it. */
  finishEvent: (db, organizationId, id, data) =>
    db.webhookEvent.updateMany({
      where: { id, organizationId, status: 'RECEIVED' },
      data: { ...data, processedAt: new Date() },
    }),
  listDeliveries: (db, organizationId, endpointId, { outcome, ...page }) => {
    const { beforeId, take } = pageArgs(page);
    return db.webhookDelivery.findMany({
      where: { organizationId, endpointId, outcome, id: beforeId },
      select: {
        id: true,
        eventId: true,
        outcome: true,
        failureReason: true,
        bodyBytes: true,
        requestId: true,
        receivedAt: true,
      },
      orderBy: { id: 'desc' },
      take,
    });
  },
};
