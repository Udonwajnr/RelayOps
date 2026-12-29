import { idsIn, pageArgs } from '../../utils/pagination.js';

// The encrypted input is left out, so ordinary reads cannot leak it.
const FIELDS = {
  id: true,
  queue: true,
  type: true,
  status: true,
  integrationId: true,
  webhookEventId: true,
  executionId: true,
  scheduleId: true,
  workflowExecutionId: true,
  attempts: true,
  maxAttempts: true,
  errorCode: true,
  errorMessage: true,
  requestedById: true,
  requestId: true,
  scheduledFor: true,
  startedAt: true,
  finishedAt: true,
  createdAt: true,
  requestFingerprint: true,
};
const UNFINISHED = { in: ['QUEUED', 'ACTIVE'] };

export const jobsRepository = {
  create: (db, data) => db.backgroundJob.create({ data, select: FIELDS }),
  setInput: (db, organizationId, id, data) =>
    db.backgroundJob.update({ where: { id, organizationId }, data, select: { id: true } }),
  find: (db, organizationId, id) =>
    db.backgroundJob.findUnique({ where: { id, organizationId }, select: FIELDS }),
  findByKey: (db, organizationId, idempotencyKey) =>
    db.backgroundJob.findUnique({
      where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
      select: FIELDS,
    }),
  list: async (db, organizationId, { status, queue, type, integrationId, ...page }) => {
    const { beforeId, take } = pageArgs(page);
    const id = status
      ? idsIn(await db.$queryRaw`
          SELECT id FROM background_job_ids(${organizationId}::uuid, ${status}::"JobStatus",
            ${queue ?? null}::text, ${type ?? null}::text, ${integrationId ?? null}::uuid,
            ${page.cursor ?? null}::uuid, ${take}::integer) AS id`)
      : beforeId;
    return db.backgroundJob.findMany({
      where: { organizationId, queue, type, integrationId, id },
      select: FIELDS,
      orderBy: { id: 'desc' },
      take,
    });
  },
  /** One row per queue and status. Queued jobs split by whether they are due. */
  count: (db, organizationId) =>
    db.$queryRaw`
      SELECT queue, count(*)::integer AS count,
        CASE WHEN status = 'QUEUED' AND scheduled_for > now() THEN 'delayed'
             WHEN status = 'QUEUED' THEN 'waiting'
             ELSE lower(status::text) END AS state
      FROM background_jobs WHERE organization_id = ${organizationId}::uuid GROUP BY 1, 3`,

  /**
   * Also takes over an active job: BullMQ delivers one again only after its
   * worker stopped renewing the lock. Includes the encrypted input.
   */
  claim: async (db, organizationId, id) => {
    const [job] = await db.backgroundJob.updateManyAndReturn({
      where: { id, organizationId, status: UNFINISHED },
      data: { status: 'ACTIVE', attempts: { increment: 1 }, startedAt: new Date() },
    });
    return job ?? null;
  },
  /** Fails to match if the job was taken over since this attempt started. */
  settle: async (db, { organizationId, id, attempts }, data) => {
    const { count } = await db.backgroundJob.updateMany({
      where: { id, organizationId, status: 'ACTIVE', attempts },
      data,
    });
    return count === 1;
  },
  cancel: async (db, organizationId, id) => {
    const { count } = await db.backgroundJob.updateMany({
      where: { id, organizationId, status: 'QUEUED' },
      data: { status: 'CANCELLED', finishedAt: new Date(), inputCiphertext: null, keyVersion: null },
    });
    return count === 1;
  },
  /** Stops the pending continuation of workflow executions. */
  cancelForWorkflowExecutions: (db, organizationId, executionIds) =>
    db.backgroundJob.updateMany({
      where: { organizationId, workflowExecutionId: { in: executionIds }, status: 'QUEUED' },
      data: { status: 'CANCELLED', finishedAt: new Date() },
    }),
  requeue: (db, organizationId, id) =>
    db.backgroundJob.updateMany({
      where: { id, organizationId, status: UNFINISHED },
      data: { status: 'QUEUED', publishedAt: null },
    }),

  // Across organizations, through database functions. For the worker only.
  listUnpublished: (db, limit) =>
    db.$queryRaw`
      SELECT id, organization_id AS "organizationId", queue, type, max_attempts AS "maxAttempts",
        scheduled_for AS "scheduledFor", request_id AS "requestId"
      FROM list_unpublished_jobs(${limit}::integer)`,
  markPublished: (db, ids) => db.$executeRaw`SELECT mark_jobs_published(${ids}::uuid[])`,
  listUnfinished: (db, { before, afterId, limit }) =>
    db.$queryRaw`
      SELECT id, organization_id AS "organizationId", queue
      FROM list_unfinished_jobs(${before}::timestamptz, ${afterId}::uuid, ${limit}::integer)`,
  failInterruptedExecutions: async (db, before) => {
    const [row] = await db.$queryRaw`
      SELECT fail_interrupted_executions(${before}::timestamptz) AS count`;
    return row.count;
  },
  eraseWorkflowData: async (db, { before, limit }) => {
    const [row] = await db.$queryRaw`
      SELECT erase_workflow_data(${before}::timestamptz, ${limit}::integer) AS count`;
    return row.count;
  },
  purgeExpired: async (db, { jobsBefore, limit }) => {
    const [row] = await db.$queryRaw`
      SELECT jobs, refresh_tokens AS "refreshTokens"
      FROM purge_expired_records(${jobsBefore}::timestamptz, ${limit}::integer)`;
    return row;
  },
};
