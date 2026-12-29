/** The only place that names queues. Values are part of the Redis key layout. */
export const QUEUES = Object.freeze({
  executions: 'integration-executions',
  webhooks: 'webhook-deliveries',
  workflows: 'workflow-executions',
  schedules: 'scheduled-tasks',
  maintenance: 'maintenance-tasks',
});

/** Jobs that organizations own. Each has a row in background_jobs. */
export const JOB_TYPES = Object.freeze({
  'integration.execute': QUEUES.executions,
  'webhook.process': QUEUES.webhooks,
  'workflow.run': QUEUES.workflows,
});

/** Platform upkeep, repeated by BullMQ. The key is also the schedule's ID. */
export const MAINTENANCE_SCHEDULES = Object.freeze({
  'republish-lost-jobs': { every: 60_000 },
  'fail-interrupted-executions': { every: 5 * 60_000 },
  'purge-expired-records': { pattern: '17 3 * * *', tz: 'UTC' },
});

/**
 * Half of each delay is random, so that jobs which failed together do not
 * return together. Finished jobs stay in Redis briefly, for operators only:
 * PostgreSQL keeps the history.
 */
export function defaultJobOptions({ maxAttempts, backoffMs }) {
  const retries = {
    attempts: maxAttempts,
    backoff: { type: 'exponential', delay: backoffMs, jitter: 0.5 },
    removeOnComplete: { age: 3600, count: 1000 },
    removeOnFail: { age: 7 * 24 * 3600, count: 5000 },
    stackTraceLimit: 0,
  };
  return {
    [QUEUES.executions]: retries,
    [QUEUES.webhooks]: retries,
    [QUEUES.workflows]: retries,
    // Repeated by their schedule anyway, so a few quick attempts are enough.
    [QUEUES.schedules]: { ...retries, attempts: 3, removeOnComplete: true },
    [QUEUES.maintenance]: { ...retries, attempts: 3, removeOnComplete: { count: 50 } },
  };
}
