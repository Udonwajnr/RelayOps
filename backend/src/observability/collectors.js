import { createProbe } from './probe.js';

export function collectDependencies(metrics, dependencies) {
  metrics.onScrape(async () => {
    await Promise.all(
      Object.entries(dependencies).map(async ([dependency, isUp]) => {
        metrics.dependencyUp.set({ dependency }, (await isUp()) ? 1 : 0);
      }),
    );
  });
}

/** `pool` is the pg pool behind Prisma. */
export function collectPool(metrics, pool) {
  metrics.onScrape(async () => {
    metrics.poolConnections.set({ state: 'idle' }, pool.idleCount);
    metrics.poolConnections.set({ state: 'busy' }, pool.totalCount - pool.idleCount);
    metrics.poolWaiting.set(pool.waitingCount);
    metrics.poolLimit.set(pool.options.max);
  });
}

/**
 * State of the whole platform, read from Redis and PostgreSQL when Prometheus
 * asks. The API reports it, because it matters most when no worker is left.
 * Several instances report the same numbers, so queries use max(), not sum().
 *
 * A value that cannot be read disappears. The last known one would look current.
 */
export function collectPlatform(metrics, { prisma, queues, logger }) {
  const observe = (source, read, gauges, update) => {
    const onChange = ({ ok, error }) => {
      if (!ok) logger.warn({ err: error, source }, 'Platform metrics are unavailable');
    };
    const probe = createProbe(read, { ttlMs: 5000, timeoutMs: 3000, onChange });
    metrics.onScrape(async () => {
      const { ok, value } = await probe();
      // reset() would set a gauge without labels to 0 instead of removing it.
      for (const gauge of gauges) gauge.labelNames.length > 0 ? gauge.reset() : gauge.remove();
      if (ok) update(value);
    });
  };

  observe(
    'database counts',
    async () => {
      const [row] = await prisma.$queryRaw`SELECT * FROM operational_counts()`;
      return row;
    },
    [metrics.workflowsUnfinished, metrics.unpublishedJobs, metrics.unpublishedAge],
    (row) => {
      for (const status of ['queued', 'running', 'waiting']) {
        metrics.workflowsUnfinished.set({ status: status.toUpperCase() }, row[status]);
      }
      metrics.unpublishedJobs.set(row.unpublished_jobs);
      metrics.unpublishedAge.set(row.oldest_unpublished_seconds);
    },
  );
  if (!queues) return;
  observe('queue counts', () => queues.counts(), [metrics.queueJobs], (counts) => {
    for (const [queue, states] of Object.entries(counts)) {
      for (const [state, count] of Object.entries(states)) metrics.queueJobs.set({ queue, state }, count);
    }
  });
  observe('queue workers', () => queues.workerCounts(), [metrics.queueWorkers], (counts) => {
    for (const [queue, count] of Object.entries(counts)) metrics.queueWorkers.set({ queue }, count);
  });
}
