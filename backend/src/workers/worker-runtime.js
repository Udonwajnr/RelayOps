import { UnrecoverableError, Worker } from 'bullmq';
import { createWorkerRedisClient } from '../config/redis.js';
import { createDispatcher } from '../modules/jobs/dispatcher.js';
import { createJobRunner } from '../modules/jobs/job-runner.js';
import { createMetrics } from '../observability/metrics.js';
import { QUEUES } from '../queues/queue-config.js';
import { createQueues } from '../queues/queues.js';
import { createServices } from '../services.js';
import { createSecretBox } from '../utils/secret-box.js';
import { repeat } from './repeat.js';

const SCHEDULE_SYNC_MS = 15_000;
const STATUS_LOG_MS = 60_000;

/** Makes BullMQ wait and deliver the job again. */
class RetryLater extends Error {}

/**
 * Connects the queues to the services. Processors only translate: a BullMQ job
 * becomes a service call, and its result becomes the answer BullMQ expects.
 */
export function createWorkerRuntime({
  config,
  logger,
  prisma,
  connectors,
  httpClient,
  webhookEventHandlers,
  metrics = createMetrics(),
}) {
  const queues = createQueues({
    redisUrl: config.queueRedisUrl,
    prefix: config.queuePrefix,
    jobs: config.jobs,
    logger,
  });
  const services = createServices({
    config,
    logger,
    prisma,
    connectors,
    httpClient,
    queues,
    webhookEventHandlers,
    metrics,
  });
  const { executionService, webhookService, scheduleService } = services;
  const { workflowEngine, workflowExecutionService } = services;
  const { retentionDays } = config.jobs;
  const dispatcher = createDispatcher({ prisma, queues, logger, retentionDays });

  const eventOf = (job) => ({ organizationId: job.organizationId, eventId: job.webhookEventId });
  const runner = createJobRunner({
    prisma,
    secretBox: createSecretBox(config.encryption),
    logger,
    handlers: {
      'integration.execute': { run: executionService.runJob },
      'webhook.process': {
        run: ({ job }) => webhookService.processEvent(eventOf(job)),
        onFailed: (tx, job) => webhookService.failEvent(tx, eventOf(job)),
      },
      'workflow.run': { run: workflowEngine.run, onFailed: workflowEngine.fail },
    },
  });

  const maintenance = {
    'republish-lost-jobs': dispatcher.republishLostJobs,
    'fail-interrupted-executions': dispatcher.failInterruptedExecutions,
    'purge-expired-records': dispatcher.purgeExpiredRecords,
  };

  // The outcome is already in PostgreSQL. Redis is told only whether to retry,
  // and never sees more than an error code.
  async function processOwnedJob({ data }) {
    const { status, errorCode } = await runner.run(data);
    if (status === 'RETRY') throw new RetryLater(errorCode);
    if (status === 'FAILED') throw new UnrecoverableError(errorCode);
    return status === 'SKIPPED' ? 'skipped' : 'completed';
  }
  async function processScheduleTick({ data, opts, timestamp }) {
    const tick = { ...data, tickAt: opts.prevMillis ?? timestamp };
    if (data.workflowId) await workflowExecutionService.startFromSchedule(tick);
    else await scheduleService.trigger(tick);
  }
  async function processMaintenance({ name }) {
    const task = maintenance[name];
    if (!task) throw new UnrecoverableError('UNKNOWN_TASK');
    logger.info({ task: name, result: await task() }, 'Maintenance task completed');
  }

  let connection;
  let workers = [];
  let loops = [];
  const active = new Set();

  /** What BullMQ will do with a job whose processor threw this. */
  function outcomeOf(err, job) {
    if (err instanceof UnrecoverableError) return 'failed';
    return err instanceof RetryLater || job.attemptsMade + 1 < job.opts.attempts ? 'retried' : 'failed';
  }

  function startWorker(name, concurrency, processor) {
    async function measured(job) {
      const startedAt = performance.now();
      let outcome;
      try {
        // Not returned, because BullMQ would store it in Redis.
        outcome = (await processor(job)) ?? 'completed';
      } catch (err) {
        outcome = outcomeOf(err, job);
        throw err;
      } finally {
        metrics.jobs.inc({ queue: name, outcome });
        metrics.jobDuration.observe({ queue: name }, (performance.now() - startedAt) / 1000);
      }
    }
    const tracked = (job) => {
      const run = measured(job).finally(() => active.delete(run));
      active.add(run);
      return run;
    };
    const worker = new Worker(name, tracked, { connection, prefix: config.queuePrefix, concurrency });
    worker.on('failed', (job, err) => {
      // The runner has logged the outcomes it knows about.
      if (err instanceof RetryLater || err instanceof UnrecoverableError) return;
      logger.error({ err, queue: name, task: job?.name, bullJobId: job?.id }, 'Job processor failed');
    });
    worker.on('stalled', (jobId) => {
      metrics.jobsStalled.inc({ queue: name });
      logger.warn({ queue: name, jobId }, 'Job stalled');
    });
    worker.on('error', (err) => logger.debug({ err, queue: name }, 'Worker error'));
    return worker;
  }

  return {
    services,
    dispatcher,
    queues,

    start() {
      const { worker } = config;
      connection = createWorkerRedisClient(config.queueRedisUrl, logger);
      workers = [
        startWorker(QUEUES.executions, worker.executionConcurrency, processOwnedJob),
        startWorker(QUEUES.webhooks, worker.webhookConcurrency, processOwnedJob),
        startWorker(QUEUES.workflows, worker.workflowConcurrency, processOwnedJob),
        startWorker(QUEUES.schedules, worker.scheduleConcurrency, processScheduleTick),
        startWorker(QUEUES.maintenance, 1, processMaintenance),
      ];
      const whenReady = (work) => async () => {
        if (queues.isReady()) await work();
      };
      const loop = (name, everyMs, work) => repeat({ name, everyMs, work: whenReady(work), logger });
      loops = [
        loop('publish-jobs', worker.publishIntervalMs, dispatcher.publishPending),
        loop('sync-schedules', SCHEDULE_SYNC_MS, dispatcher.syncSchedules),
        loop('log-queue-status', STATUS_LOG_MS, async () => {
          logger.info({ queues: await queues.counts() }, 'Queue status');
        }),
      ];
    },

    /** Takes no new jobs and waits for the running ones. */
    async close() {
      await Promise.all(loops.map((loop) => loop.stop()));
      if (connection?.status === 'ready') {
        await Promise.all(workers.map((worker) => worker.close()));
      } else {
        // Without Redis, BullMQ's close() waits for ever. No new job can arrive
        // either, and the results of running ones are recorded in PostgreSQL.
        await Promise.allSettled(active);
        for (const worker of workers) worker.close(true).catch(() => {});
      }
      await queues.close();
      connection?.disconnect();
    },
  };
}
