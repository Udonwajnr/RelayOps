import { withOrganization } from '../../database/access-context.js';
import { isUniqueViolation } from '../../database/client.js';
import { AppError } from '../../utils/app-error.js';
import { fingerprint } from '../../utils/fingerprint.js';
import { toPage } from '../../utils/pagination.js';
import { credentialContext } from '../../utils/secret-box.js';
import { JobFailure } from '../jobs/job-failure.js';
import { jobsRepository } from '../jobs/jobs.repository.js';
import { toJob } from '../jobs/jobs.service.js';
import { integrationsRepository as repository } from './integrations.repository.js';
import { integrationNotFound } from './integrations.service.js';

const toExecution = (row) => ({
  id: row.id,
  integrationId: row.integrationId,
  trigger: row.trigger,
  status: row.status,
  method: row.method,
  url: row.url,
  httpStatus: row.httpStatus,
  attempts: row.attempts,
  durationMs: row.durationMs,
  error: row.errorCode ? { code: row.errorCode, message: row.errorMessage } : null,
  request: row.requestMeta,
  response: row.responseMeta,
  requestedById: row.requestedById,
  requestId: row.requestId,
  startedAt: row.startedAt,
  finishedAt: row.finishedAt,
});

export function createExecutionService({
  prisma,
  connectors,
  engine,
  secretBox,
  jobService,
  logger,
  metrics,
}) {
  function assertUsable(integration, connector) {
    if (integration.status !== 'ACTIVE') {
      throw new AppError(409, 'INTEGRATION_DISABLED', 'This integration is disabled');
    }
    if (!connector || !integration.connector.enabled) {
      throw new AppError(409, 'CONNECTOR_UNAVAILABLE', 'This connector is not available');
    }
    if (integration.authType === 'NONE') return;
    if (!integration.credential) {
      throw new AppError(409, 'CREDENTIALS_REQUIRED', 'Credentials must be set first');
    }
    if (integration.credential.expiresAt && integration.credential.expiresAt <= new Date()) {
      throw new AppError(409, 'CREDENTIALS_EXPIRED', 'The credentials have expired');
    }
  }

  /** Checks that a request could be sent now, and builds it. */
  async function prepare(tx, { organizationId, integrationId, input }) {
    const integration = await repository.findForExecution(tx, organizationId, integrationId);
    if (!integration) throw integrationNotFound();
    const connector = connectors.get(integration.connectorKey);
    assertUsable(integration, connector);
    const { config } = integration;
    const request = connector.buildRequest(config, input ?? connector.getTestRequest(config));
    return { integration, connector, request };
  }

  function finish(organizationId, execution, outcome) {
    const { error, response } = outcome;
    return withOrganization(prisma, organizationId, async (tx) => {
      if (execution.trigger === 'TEST') {
        const connectionStatus = error ? 'FAILING' : 'HEALTHY';
        await repository.recordTest(tx, organizationId, execution.integrationId, connectionStatus);
      }
      return repository.finishExecution(tx, organizationId, execution.id, {
        status: error ? 'FAILED' : 'SUCCEEDED',
        httpStatus: outcome.httpStatus,
        attempts: outcome.attempts,
        durationMs: outcome.durationMs,
        errorCode: error?.code,
        errorMessage: error?.message,
        ...(response && {
          responseMeta: {
            contentType: response.headers['content-type'] ?? null,
            bodyBytes: outcome.responseBytes,
          },
        }),
        finishedAt: new Date(),
      });
    });
  }

  /**
   * Records the execution before sending, so that a crash leaves a trace, and
   * sends outside any transaction, so that a slow service holds no connection.
   */
  async function run({
    organizationId,
    integrationId,
    userId,
    requestId,
    trigger,
    idempotencyKey,
    input,
    singleAttempt = false,
    timeoutMs,
  }) {
    const requestFingerprint = fingerprint({ integrationId, input });

    const findPrevious = async () => {
      if (!idempotencyKey) return null;
      const previous = await withOrganization(prisma, organizationId, (tx) =>
        repository.findExecutionByKey(tx, organizationId, idempotencyKey),
      );
      if (previous && previous.requestFingerprint !== requestFingerprint) {
        throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This key was used for another request');
      }
      return previous && { replayed: true, execution: toExecution(previous), response: null };
    };

    const previous = await findPrevious();
    if (previous) return previous;

    let started;
    try {
      started = await withOrganization(prisma, organizationId, async (tx) => {
        const { integration, connector, request } = await prepare(tx, {
          organizationId,
          integrationId,
          input,
        });
        const { authType, credential } = integration;
        const config = { ...integration.config };
        if (singleAttempt) config.retry = { ...config.retry, maxAttempts: 1 };
        if (timeoutMs) config.timeoutMs = Math.min(config.timeoutMs, timeoutMs);
        const secret = credential
          ? secretBox.decrypt(credential, credentialContext({ organizationId, integrationId }))
          : null;
        const execution = await repository.createExecution(tx, {
          organizationId,
          integrationId,
          trigger,
          method: request.method,
          url: request.url.origin + request.url.pathname,
          requestMeta: {
            headerNames: Object.keys(request.headers),
            queryNames: [...request.url.searchParams.keys()],
            bodyBytes: request.body?.length ?? 0,
          },
          idempotencyKey,
          requestFingerprint,
          requestedById: userId,
          requestId,
        });
        return { execution, call: { connector, request, config, authType, secret } };
      });
    } catch (err) {
      // Another request with the same key was recorded a moment earlier.
      if (isUniqueViolation(err)) {
        const winner = await findPrevious();
        if (winner) return winner;
      }
      throw err;
    }

    const { execution, call } = started;
    const connector = call.connector.key;
    let outcome;
    try {
      outcome = await engine.run(call);
    } catch (err) {
      const error = { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' };
      await finish(organizationId, execution, { error, attempts: 1 });
      metrics.integrationExecutions.inc({ connector, trigger, status: 'FAILED' });
      throw err;
    }
    const finished = await finish(organizationId, execution, outcome);
    metrics.integrationExecutions.inc({ connector, trigger, status: finished.status });
    metrics.integrationDuration.observe({ connector }, outcome.durationMs / 1000);

    logger[outcome.error ? 'warn' : 'info'](
      {
        requestId,
        organizationId,
        integrationId,
        executionId: finished.id,
        connector,
        trigger,
        status: finished.status,
        httpStatus: finished.httpStatus,
        attempts: finished.attempts,
        durationMs: finished.durationMs,
        errorCode: finished.errorCode,
      },
      'Integration execution finished',
    );
    return {
      replayed: false,
      execution: toExecution(finished),
      response: outcome.response ?? null,
      retryable: outcome.error?.retryable ?? false,
    };
  }

  /**
   * One attempt at a background request, with any failure thrown as JobFailure.
   *
   * Only GET is ever sent twice: each attempt is a new execution. Other methods
   * use one key for all attempts, so when a worker dies after sending, the next
   * attempt finds that execution and stops, because nobody can know whether the
   * request took effect. API keys cannot contain ":", so `key` never collides
   * with them.
   */
  async function runAttempt({ key, attempt, ...request }) {
    const isRepeatable = request.input.method === 'GET';
    const { replayed, execution, response, retryable } = await run({
      ...request,
      idempotencyKey: isRepeatable ? `${key}:${attempt}` : key,
      // The caller does the retrying, or the two would multiply.
      singleAttempt: true,
    });
    const executionId = execution.id;
    if (execution.status === 'SUCCEEDED') return { executionId, response, replayed };
    if (replayed && ['RUNNING', 'INTERRUPTED'].includes(execution.error?.code ?? execution.status)) {
      throw new JobFailure(
        'OUTCOME_UNKNOWN',
        'The request may have been sent, so it was not repeated. Check the service first',
        { executionId },
      );
    }
    const { code, message } = execution.error;
    throw new JobFailure(code, message, { retryable: isRepeatable && retryable, executionId });
  }

  /** Null, or the job recorded earlier for the same idempotency key. */
  async function findPreviousJob({ organizationId, idempotencyKey, requestFingerprint }) {
    if (!idempotencyKey) return null;
    const previous = await withOrganization(prisma, organizationId, (tx) =>
      jobsRepository.findByKey(tx, organizationId, idempotencyKey),
    );
    if (previous && previous.requestFingerprint !== requestFingerprint) {
      throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This key was used for another request');
    }
    return previous && { replayed: true, job: toJob(previous) };
  }

  return {
    execute: (request) => run({ ...request, trigger: 'MANUAL' }),
    test: (request) => run({ ...request, trigger: 'TEST' }),

    /** Rejects if the integration could not run this input now. */
    async assertExecutable(tx, request) {
      await prepare(tx, request);
    },

    /** Records the request as a job. Problems visible now are reported now. */
    async enqueue({ organizationId, integrationId, userId, requestId, idempotencyKey, input, runAt }) {
      const requestFingerprint = fingerprint({ integrationId, input, runAt });
      const key = { organizationId, idempotencyKey, requestFingerprint };
      const previous = await findPreviousJob(key);
      if (previous) return previous;
      try {
        const job = await withOrganization(prisma, organizationId, async (tx) => {
          await prepare(tx, { organizationId, integrationId, input });
          return jobService.enqueue(tx, {
            type: 'integration.execute',
            organizationId,
            integrationId,
            requestedById: userId,
            requestId,
            idempotencyKey,
            requestFingerprint,
            scheduledFor: runAt,
            input,
          });
        });
        return { replayed: false, job: toJob(job) };
      } catch (err) {
        const winner = isUniqueViolation(err) && (await findPreviousJob(key));
        if (winner) return winner;
        throw err;
      }
    },

    /** Runs one attempt of an integration job. */
    async runJob({ job, input }) {
      const { executionId } = await runAttempt({
        organizationId: job.organizationId,
        integrationId: job.integrationId,
        userId: job.requestedById,
        requestId: job.requestId,
        trigger: job.scheduleId ? 'SCHEDULE' : 'JOB',
        key: `job:${job.id}`,
        attempt: job.attempts,
        input,
      });
      return { executionId };
    },

    /** Runs one attempt of a workflow step, which also needs the response. */
    async runStep(request) {
      const result = await runAttempt({ ...request, trigger: 'WORKFLOW' });
      if (result.replayed) {
        throw new JobFailure(
          'RESPONSE_LOST',
          'The request succeeded, but RelayOps stopped before saving the response',
          { executionId: result.executionId },
        );
      }
      return result;
    },

    async list(organizationId, query) {
      const rows = await withOrganization(prisma, organizationId, (tx) =>
        repository.listExecutions(tx, organizationId, query),
      );
      const { items, nextCursor } = toPage(rows, query.limit);
      return { items: items.map(toExecution), nextCursor };
    },

    async get(organizationId, executionId) {
      const row = await withOrganization(prisma, organizationId, (tx) =>
        repository.findExecution(tx, organizationId, executionId),
      );
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Execution not found');
      return toExecution(row);
    },
  };
}
