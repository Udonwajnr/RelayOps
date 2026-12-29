import { Queue } from 'bullmq';
import { createRedisClient } from '../config/redis.js';
import { defaultJobOptions, QUEUES } from './queue-config.js';

const COUNTED_STATES = ['waiting', 'active', 'delayed', 'completed', 'failed'];
const SCHEDULE_PAGE = 500;
const LIVE_STATES = new Set(['waiting', 'active', 'delayed', 'prioritized', 'waiting-children']);

/**
 * The producer side of the queues, and the only module that writes to them.
 * Payloads hold identifiers only.
 *
 * BullMQ waits for ever for a connection that is down, so every call here
 * checks the connection first and rejects instead.
 */
export function createQueues({ redisUrl, prefix, jobs, logger }) {
  const connection = createRedisClient(redisUrl, logger, { commandTimeout: 5000 });
  const defaults = defaultJobOptions(jobs);
  const queues = new Map(
    Object.values(QUEUES).map((name) => {
      const queue = new Queue(name, { connection, prefix, defaultJobOptions: defaults[name] });
      // Connection errors are reported once per outage by the client itself.
      queue.on('error', (err) => logger.debug({ err, queue: name }, 'Queue error'));
      return [name, queue];
    }),
  );
  const isReady = () => connection.status === 'ready';
  const get = (name) => {
    if (!isReady()) throw new Error('Redis is not connected');
    return queues.get(name);
  };

  async function schedulesOf(name) {
    const queue = get(name);
    const found = [];
    for (let start = 0; ; start += SCHEDULE_PAGE) {
      const page = await queue.getJobSchedulers(start, start + SCHEDULE_PAGE - 1, true);
      found.push(...page);
      if (page.length < SCHEDULE_PAGE) return new Map(found.map((entry) => [entry.key, entry]));
    }
  }

  const workerCounts = async () => {
    const entries = Object.values(QUEUES).map(async (name) => [name, await get(name).getWorkersCount()]);
    return Object.fromEntries(await Promise.all(entries));
  };

  return {
    isReady,

    /** Rejects unless Redis answers. */
    async ping() {
      if (!isReady()) throw new Error('Redis is not connected');
      await connection.ping();
    },

    /** Connected workers per queue, for the whole platform. */
    workerCounts,

    /** Publishing the same job again does nothing while BullMQ still has it. */
    async publish(name, jobs) {
      await get(name).addBulk(
        jobs.map(({ id, organizationId, type, maxAttempts, scheduledFor, requestId }) => ({
          name: type,
          data: { organizationId, jobId: id, requestId },
          opts: {
            jobId: id,
            attempts: maxAttempts,
            delay: Math.max(0, scheduledFor.getTime() - Date.now()),
          },
        })),
      );
    },

    /** Whether BullMQ will still deliver this job. */
    async isLive(name, jobId) {
      return LIVE_STATES.has(await get(name).getJobState(jobId));
    },

    /** Has no effect on a job that a worker is running. */
    remove: async (name, jobId) => get(name).remove(jobId),

    /** Registered schedules by ID, each with `pattern`, `every` and `tz`. */
    schedulesOf,
    /** Replaces a schedule with the same ID, so none can exist twice. */
    upsertSchedule: async (name, id, timing, data = {}) =>
      get(name).upsertJobScheduler(id, timing, { name: name === QUEUES.schedules ? 'trigger' : id, data }),
    removeSchedule: async (name, id) => get(name).removeJobScheduler(id),

    /** Platform-wide numbers for operators. Never return them to an organization. */
    async counts() {
      const entries = Object.values(QUEUES).map(async (name) => [
        name,
        await get(name).getJobCounts(...COUNTED_STATES),
      ]);
      return Object.fromEntries(await Promise.all(entries));
    },

    /** Whether Redis answers, and which queues have a worker. Never rejects. */
    async status() {
      const down = Object.fromEntries(Object.values(QUEUES).map((name) => [name, 'unavailable']));
      if (!isReady()) return down;
      try {
        const entries = Object.entries(await workerCounts());
        return Object.fromEntries(entries.map(([name, count]) => [name, count > 0 ? 'ok' : 'no_workers']));
      } catch (err) {
        logger.warn({ err }, 'Queue status check failed');
        return down;
      }
    },

    async close() {
      if (isReady()) await Promise.all([...queues.values()].map((queue) => queue.close()));
      connection.disconnect();
    },
  };
}
