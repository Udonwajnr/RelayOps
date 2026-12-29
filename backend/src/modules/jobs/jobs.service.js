import { withOrganization } from '../../database/access-context.js';
import { JOB_TYPES, QUEUES } from '../../queues/queue-config.js';
import { AppError } from '../../utils/app-error.js';
import { toPage } from '../../utils/pagination.js';
import { jobInputContext } from '../../utils/secret-box.js';
import { jobsRepository as repository } from './jobs.repository.js';

const jobNotFound = () => new AppError(404, 'NOT_FOUND', 'Job not found');

export const toJob = (row) => ({
  id: row.id,
  queue: row.queue,
  type: row.type,
  status: row.status,
  integrationId: row.integrationId,
  webhookEventId: row.webhookEventId,
  executionId: row.executionId,
  scheduleId: row.scheduleId,
  workflowExecutionId: row.workflowExecutionId,
  attempts: row.attempts,
  maxAttempts: row.maxAttempts,
  error: row.errorCode ? { code: row.errorCode, message: row.errorMessage } : null,
  requestedById: row.requestedById,
  requestId: row.requestId,
  createdAt: row.createdAt,
  scheduledFor: row.scheduledFor,
  startedAt: row.startedAt,
  finishedAt: row.finishedAt,
});

/** `queues` may be null: jobs are then recorded, and published by a worker. */
export function createJobService({ prisma, secretBox, queues, logger, maxAttempts }) {
  return {
    /**
     * Records a job inside the caller's transaction, so that work and job are
     * saved together or not at all. The caller must have verified that the
     * related rows belong to the organization. The worker publishes it.
     */
    async enqueue(tx, { type, input, ...job }) {
      const row = await repository.create(tx, { ...job, type, queue: JOB_TYPES[type], maxAttempts });
      if (input !== undefined) {
        const context = jobInputContext({ organizationId: job.organizationId, id: row.id });
        const { ciphertext, keyVersion } = secretBox.encrypt(input, context);
        await repository.setInput(tx, job.organizationId, row.id, {
          inputCiphertext: ciphertext,
          keyVersion,
        });
      }
      return row;
    },

    /** Joins the transaction that cancels the executions. */
    cancelForWorkflowExecutions: (tx, organizationId, executionIds) =>
      repository.cancelForWorkflowExecutions(tx, organizationId, executionIds),

    async list(organizationId, query) {
      const rows = await withOrganization(prisma, organizationId, (tx) =>
        repository.list(tx, organizationId, query),
      );
      const { items, nextCursor } = toPage(rows, query.limit);
      return { items: items.map(toJob), nextCursor };
    },

    async get(organizationId, jobId) {
      const row = await withOrganization(prisma, organizationId, (tx) =>
        repository.find(tx, organizationId, jobId),
      );
      if (!row) throw jobNotFound();
      return toJob(row);
    },

    /** Only a job that is not running can be cancelled: a sent request cannot be recalled. */
    async cancel(organizationId, jobId) {
      const job = await withOrganization(prisma, organizationId, async (tx) => {
        const found = await repository.find(tx, organizationId, jobId);
        if (!found) throw jobNotFound();
        // Without its job, an execution would wait for ever.
        if (found.workflowExecutionId) {
          const message = 'This job belongs to a workflow execution. Cancel the execution instead';
          throw new AppError(409, 'JOB_NOT_CANCELLABLE', message);
        }
        const cancelled = await repository.cancel(tx, organizationId, jobId);
        const row = await repository.find(tx, organizationId, jobId);
        if (!cancelled) {
          const message = `A job that is ${row.status.toLowerCase()} cannot be cancelled`;
          throw new AppError(409, 'JOB_NOT_CANCELLABLE', message);
        }
        return toJob(row);
      });
      // Tidying only. If this fails, the worker finds the job cancelled and skips it.
      try {
        await queues?.remove(job.queue, jobId);
      } catch (err) {
        logger.debug({ err, jobId }, 'Cancelled job stays in Redis until it is due');
      }
      logger.info({ organizationId, jobId, queue: job.queue }, 'Job cancelled');
      return job;
    },

    /** Shared queue status, with the counts of one organization only. */
    async health(organizationId) {
      const [status, rows] = await Promise.all([
        queues?.status(),
        withOrganization(prisma, organizationId, (tx) => repository.count(tx, organizationId)),
      ]);
      const owned = new Set(Object.values(JOB_TYPES));
      return Object.values(QUEUES).map((name) => {
        const counts = { waiting: 0, active: 0, delayed: 0, completed: 0, failed: 0, cancelled: 0 };
        for (const { queue, state, count } of rows) if (queue === name) counts[state] = count;
        return {
          name,
          status: status?.[name] ?? 'unavailable',
          // The other queues hold no jobs that belong to an organization.
          counts: owned.has(name) ? counts : null,
        };
      });
    },
  };
}
