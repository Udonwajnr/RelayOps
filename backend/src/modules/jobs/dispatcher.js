import { withOrganization } from '../../database/access-context.js';
import { MAINTENANCE_SCHEDULES, QUEUES } from '../../queues/queue-config.js';
import { jobsRepository } from './jobs.repository.js';
import { schedulesRepository } from './schedules.repository.js';

const BATCH = 100;
const PARALLEL = 10;
// Long enough that a job is not merely between two states.
const LOST_AFTER_MS = 2 * 60_000;
// An execution takes at most one minute.
const INTERRUPTED_AFTER_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

const sameTiming = (registered, { pattern, every, tz }) =>
  registered !== undefined &&
  (every ? Number(registered.every) === every : registered.pattern === pattern && registered.tz === tz);

/**
 * Keeps Redis in step with PostgreSQL. Every operation can be repeated, and can
 * run in several workers at once.
 */
export function createDispatcher({ prisma, queues, logger, retentionDays }) {
  async function forEachPage(fetchPage, handle) {
    let afterId = null;
    for (;;) {
      const rows = await fetchPage({ afterId, limit: BATCH });
      // In parallel, so that a long backlog costs few round trips in a row.
      for (let i = 0; i < rows.length; i += PARALLEL) {
        await Promise.all(rows.slice(i, i + PARALLEL).map(handle));
      }
      if (rows.length < BATCH) return;
      afterId = rows.at(-1).id;
    }
  }

  return {
    /** Moves recorded jobs to BullMQ. A crash between the two steps only repeats the first. */
    async publishPending() {
      let total = 0;
      for (;;) {
        const rows = await jobsRepository.listUnpublished(prisma, BATCH);
        for (const [queue, jobs] of Map.groupBy(rows, (job) => job.queue)) {
          await queues.publish(queue, jobs);
          await jobsRepository.markPublished(prisma, jobs.map(({ id }) => id));
          for (const { id: jobId, organizationId, type, requestId } of jobs) {
            logger.info({ organizationId, jobId, queue, type, requestId }, 'Job enqueued');
          }
        }
        total += rows.length;
        if (rows.length < BATCH) return total;
      }
    },

    /** Finds unfinished jobs that BullMQ no longer has, for example after Redis lost data. */
    async republishLostJobs() {
      const before = new Date(Date.now() - LOST_AFTER_MS);
      let count = 0;
      await forEachPage(
        (page) => jobsRepository.listUnfinished(prisma, { ...page, before }),
        async ({ id, organizationId, queue }) => {
          if (await queues.isLive(queue, id)) return;
          // A finished job that is still retained would block its own ID.
          await queues.remove(queue, id);
          await withOrganization(prisma, organizationId, (tx) =>
            jobsRepository.requeue(tx, organizationId, id),
          );
          logger.warn({ organizationId, jobId: id, queue }, 'Lost job will be published again');
          count += 1;
        },
      );
      return count;
    },

    /** Mirrors schedules to BullMQ. Rewriting an unchanged one would reset its timer. */
    async syncSchedules() {
      const upkeep = await queues.schedulesOf(QUEUES.maintenance);
      for (const [id, timing] of Object.entries(MAINTENANCE_SCHEDULES)) {
        if (!sameTiming(upkeep.get(id), timing)) {
          await queues.upsertSchedule(QUEUES.maintenance, id, timing);
        }
      }

      // Redis is read first: whatever it had that the database now lacks was deleted.
      const registered = await queues.schedulesOf(QUEUES.schedules);
      const mirror = async ({ id, organizationId, workflowId, pattern, timezone }) => {
        const timing = { pattern, tz: timezone };
        if (!sameTiming(registered.get(id), timing)) {
          const data = { organizationId, scheduleId: id, ...(workflowId && { workflowId }) };
          await queues.upsertSchedule(QUEUES.schedules, id, timing, data);
        }
        registered.delete(id);
      };
      await forEachPage((page) => schedulesRepository.listAll(prisma, page), mirror);
      await forEachPage((page) => schedulesRepository.listAllForWorkflows(prisma, page), mirror);
      for (const id of registered.keys()) await queues.removeSchedule(QUEUES.schedules, id);
    },

    failInterruptedExecutions: () =>
      jobsRepository.failInterruptedExecutions(prisma, new Date(Date.now() - INTERRUPTED_AFTER_MS)),

    /**
     * Deletes finished jobs and expired refresh tokens, and erases the data (not
     * the history) of old workflow executions. Nothing else is ever deleted.
     */
    async purgeExpiredRecords() {
      const jobsBefore = new Date(Date.now() - retentionDays * DAY_MS);
      const limit = 1000;
      const total = { jobs: 0, refreshTokens: 0, workflowExecutions: 0 };
      for (let erased = limit; erased === limit; ) {
        erased = await jobsRepository.eraseWorkflowData(prisma, { before: jobsBefore, limit });
        total.workflowExecutions += erased;
      }
      for (;;) {
        const deleted = await jobsRepository.purgeExpired(prisma, { jobsBefore, limit });
        total.jobs += deleted.jobs;
        total.refreshTokens += deleted.refreshTokens;
        if (deleted.jobs < limit && deleted.refreshTokens < limit) return total;
      }
    },
  };
}
