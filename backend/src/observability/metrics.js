import { Counter, collectDefaultMetrics, Gauge, Histogram, Registry } from 'prom-client';
import { QUEUES } from '../queues/queue-config.js';

export const JOB_OUTCOMES = ['completed', 'retried', 'failed', 'skipped'];
const TRIGGERS = ['MANUAL', 'WEBHOOK', 'SCHEDULE'];
const EXECUTION_RESULTS = ['SUCCEEDED', 'FAILED', 'CANCELLED'];
const STEP_TYPES = ['http', 'condition', 'transform', 'delay'];
const STEP_RESULTS = ['SUCCEEDED', 'FAILED', 'SKIPPED'];

const HTTP_SECONDS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];
const WORK_SECONDS = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];
// Executions include delays and can take up to 30 days.
const EXECUTION_SECONDS = [0.5, 1, 2.5, 5, 10, 30, 60, 300, 900, 3600, 21_600, 86_400, 604_800];

/** Every combination of the given label values. */
const combine = (labels) =>
  Object.entries(labels).reduce(
    (sets, [name, values]) => sets.flatMap((set) => values.map((value) => ({ ...set, [name]: value }))),
    [{}],
  );

/**
 * The only place that defines metrics. Each call has its own registry, so
 * nothing is registered twice and tests do not share state.
 *
 * Label values must come from a small, fixed set. Never use the ID or name of
 * an organization, user, workflow or job: logs and the database answer those
 * questions. See docs/METRICS_REFERENCE.md.
 */
export function createMetrics({ processMetrics = false } = {}) {
  const registry = new Registry();
  const collectors = [];
  if (processMetrics) collectDefaultMetrics({ register: registry });

  const define = (Type) => (name, help, labelNames = [], options = {}) =>
    new Type({ name: `relayops_${name}`, help, labelNames, registers: [registry], ...options });
  const histogram = define(Histogram);
  const gauge = (...definition) => {
    const metric = define(Gauge)(...definition);
    // It would start at 0, which is a claim that nobody has checked yet.
    if (metric.labelNames.length === 0) metric.remove();
    return metric;
  };
  /**
   * With `known` label values the series start at 0. Otherwise a counter first
   * appears as 1, and Prometheus never sees that increase.
   */
  const counter = (name, help, labelNames, known) => {
    const metric = define(Counter)(name, help, labelNames);
    if (known) for (const labels of combine(known)) metric.inc(labels, 0);
    return metric;
  };

  const queue = Object.values(QUEUES);
  const metrics = {
    httpRequests: counter('http_requests_total', 'API requests by route template and status code', [
      'method',
      'route',
      'status',
    ]),
    httpErrors: counter('http_errors_total', 'API error responses by error code', ['code']),
    httpDuration: histogram(
      'http_request_duration_seconds',
      'Time from receiving an API request to the end of its response',
      ['method', 'route'],
      { buckets: HTTP_SECONDS },
    ),

    workflowsCreated: counter(
      'workflow_executions_created_total',
      'Workflow executions that were started, by trigger',
      ['trigger'],
      { trigger: TRIGGERS },
    ),
    workflowsFinished: counter(
      'workflow_executions_finished_total',
      'Workflow executions that ended, by trigger and result',
      ['trigger', 'status'],
      { trigger: TRIGGERS, status: EXECUTION_RESULTS },
    ),
    workflowDuration: histogram(
      'workflow_execution_duration_seconds',
      'Time from creating a workflow execution to its end, including delays',
      ['status'],
      { buckets: EXECUTION_SECONDS },
    ),
    workflowsUnfinished: gauge(
      'workflow_executions_unfinished',
      'Workflow executions in the database that have not ended, by status',
      ['status'],
    ),
    steps: counter(
      'workflow_steps_finished_total',
      'Workflow steps that ended, by type and result',
      ['type', 'status'],
      { type: STEP_TYPES, status: STEP_RESULTS },
    ),
    stepFailures: counter(
      'workflow_step_failures_total',
      'Workflow steps that failed for good, by type and error code',
      ['type', 'code'],
    ),
    stepRetries: counter(
      'workflow_step_retries_total',
      'Attempts of workflow steps that failed and will be repeated',
      ['type'],
      { type: ['http'] },
    ),
    stepDuration: histogram(
      'workflow_step_duration_seconds',
      'Duration of one attempt of a workflow step. Delay steps are left out',
      ['type'],
      { buckets: WORK_SECONDS },
    ),

    integrationExecutions: counter(
      'integration_executions_total',
      'Requests to external services that ended, by connector, trigger and result',
      ['connector', 'trigger', 'status'],
    ),
    integrationDuration: histogram(
      'integration_execution_duration_seconds',
      'Duration of requests to external services, including direct retries',
      ['connector'],
      { buckets: WORK_SECONDS },
    ),

    jobs: counter(
      'jobs_processed_total',
      'Attempts at background jobs that ended in this worker, by outcome',
      ['queue', 'outcome'],
      { queue, outcome: JOB_OUTCOMES },
    ),
    jobDuration: histogram(
      'job_duration_seconds',
      'Duration of one attempt at a background job',
      ['queue'],
      { buckets: WORK_SECONDS },
    ),
    jobsStalled: counter(
      'jobs_stalled_total',
      'Jobs whose worker stopped renewing the lock',
      ['queue'],
      { queue },
    ),
    queueJobs: gauge(
      'queue_jobs',
      'Jobs in Redis by state. Completed and failed count only what Redis still keeps',
      ['queue', 'state'],
    ),
    queueWorkers: gauge('queue_workers', 'Workers connected to a queue', ['queue']),
    unpublishedJobs: gauge(
      'jobs_unpublished',
      'Jobs recorded in PostgreSQL that no worker has moved to Redis yet',
    ),
    unpublishedAge: gauge(
      'jobs_unpublished_oldest_age_seconds',
      'Age of the oldest job that was not moved to Redis yet',
    ),

    dependencyUp: gauge(
      'dependency_up',
      'Whether this process reaches a dependency (1) or not (0)',
      ['dependency'],
    ),
    poolConnections: gauge(
      'db_pool_connections',
      'PostgreSQL connections of this process, by state',
      ['state'],
    ),
    poolWaiting: gauge('db_pool_waiting', 'Queries that wait for a free PostgreSQL connection'),
    poolLimit: gauge('db_pool_max_connections', 'Most PostgreSQL connections this process may open'),
  };

  return {
    ...metrics,
    registry,

    /** Call it only after the final status was committed, and only for the process that wrote it. */
    countWorkflowEnd({ trigger, createdAt }, status) {
      metrics.workflowsFinished.inc({ trigger, status });
      metrics.workflowDuration.observe({ status }, (Date.now() - createdAt.getTime()) / 1000);
    },
    countStepFailure(type, code) {
      metrics.steps.inc({ type, status: 'FAILED' });
      metrics.stepFailures.inc({ type, code });
    },

    /** `collect` updates gauges just before each scrape. It must not reject. */
    onScrape(collect) {
      collectors.push(collect);
    },
    /** The current state in Prometheus' text format. */
    async render() {
      await Promise.all(collectors.map((collect) => collect()));
      return registry.metrics();
    },
  };
}
