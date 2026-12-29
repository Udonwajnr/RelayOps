import { withOrganization } from '../../database/access-context.js';
import { AppError } from '../../utils/app-error.js';
import { isWithinDepth, jsonBytes } from '../../utils/json-limits.js';
import { workflowInputContext, workflowOutputContext } from '../../utils/secret-box.js';
import { executeSchema } from '../integrations/integrations.schemas.js';
import { JobFailure } from '../jobs/job-failure.js';
import { evaluateConditions } from './conditions.js';
import { LIMITS } from './limits.js';
import { planSteps } from './plan.js';
import { createResolver } from './template.js';
import { workflowExecutionsRepository as repository } from './workflow-executions.repository.js';

// After this, the rest continues in a new job. Together with the longest request
// it stays below the worker's shutdown time, and other executions get a turn.
const DEFAULT_SLICE_MS = 10_000;
const FINAL = new Set(['SUCCEEDED', 'FAILED', 'SKIPPED', 'CANCELLED']);
const DOT_SEGMENT = /(^|\/)(\.|%2e){1,2}(\/|$)/i;

/** Thrown when another worker, or a cancellation, took the execution away. */
class OwnershipLost extends Error {}

const errorOf = ({ code, message }) => ({ errorCode: code, errorMessage: message });

/** Failures of a step. Anything else is a fault of RelayOps, and the job is retried. */
function toStepFailure(err) {
  if (err instanceof JobFailure) return err;
  if (err instanceof AppError && err.statusCode < 500) return new JobFailure(err.code, err.message);
  throw err;
}

/** Encoding keeps a value from adding path segments or a query. */
function toPathValue(text) {
  // DELETE /customers/{{id}} must never become DELETE /customers/.
  if (text.trim() === '' || text === 'null') {
    throw new JobFailure('INVALID_REQUEST', 'A value used in the path is empty');
  }
  return encodeURIComponent(text);
}

function buildRequest({ method, path, query, headers, body }, data) {
  const resolve = createResolver(data);
  const resolved = {
    method,
    path: resolve(path, { encode: toPathValue }),
    query: resolve(query),
    headers: resolve(headers),
    ...(body !== undefined && { body: resolve(body) }),
  };
  for (const part of ['query', 'headers']) {
    for (const [name, value] of Object.entries(resolved[part])) {
      resolved[part][name] = typeof value === 'string' ? value : JSON.stringify(value);
    }
  }
  if (DOT_SEGMENT.test(resolved.path)) {
    throw new JobFailure('INVALID_REQUEST', 'The path must not contain "." or ".." segments');
  }
  // The same rules as for a request sent through the API.
  const result = executeSchema.safeParse(resolved);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new JobFailure('INVALID_REQUEST', `The resolved request is not valid: ${fields}`);
  }
  return result.data;
}

export function createWorkflowEngine({
  prisma,
  secretBox,
  executionService,
  jobService,
  logger,
  metrics,
  sliceMs = DEFAULT_SLICE_MS,
}) {
  const inOrganization = ({ organizationId }, work) => withOrganization(prisma, organizationId, work);

  /** Every write goes through here, so that a worker that lost the execution writes nothing. */
  const write = (owner, data, also) =>
    inOrganization(owner, async (tx) => {
      if (!(await repository.updateOwned(tx, owner, data))) throw new OwnershipLost();
      await also?.(tx);
    });

  /** Takes over the execution and loads everything that is known about it. */
  async function begin(owner) {
    return inOrganization(owner, async (tx) => {
      const { organizationId, executionId } = owner;
      const isOwner = await repository.takeOwnership(tx, owner);
      const row = await repository.findWithSteps(tx, organizationId, executionId);
      if (!row) return null;
      if (!isOwner) {
        // Cancelled while a worker that has since died was running a step.
        if (row.status === 'CANCELLED' && row.currentJobId === owner.jobId) {
          const message = 'RelayOps stopped before the result was recorded';
          const error = errorOf({ code: 'INTERRUPTED', message });
          await repository.failRunningSteps(tx, organizationId, executionId, error);
        }
        return null;
      }
      await repository.setStarted(tx, organizationId, executionId);
      return row;
    });
  }

  /** The data that references can reach: trigger, finished steps, and the execution's ID. */
  function loadData(row) {
    const { inputCiphertext: ciphertext, keyVersion } = row;
    const trigger = secretBox.decrypt({ ciphertext, keyVersion }, workflowInputContext(row));
    const data = { trigger, steps: {}, execution: { id: row.id } };
    let bytes = jsonBytes(trigger);
    for (const step of row.steps) {
      if (!FINAL.has(step.status)) continue;
      const entry = { status: step.status };
      if (step.outputCiphertext !== null) {
        const stored = { ciphertext: step.outputCiphertext, keyVersion: step.keyVersion };
        entry.output = secretBox.decrypt(stored, workflowOutputContext(step));
        bytes += jsonBytes(entry.output);
      }
      data.steps[step.stepId] = entry;
    }
    return { data, bytes };
  }

  async function runJob({ job }) {
    const owner = {
      organizationId: job.organizationId,
      executionId: job.workflowExecutionId,
      jobId: job.id,
      attempt: job.attempts,
    };
    const row = await begin(owner);
    if (!row) return;

    const log = logger.child({
      organizationId: owner.organizationId,
      workflowId: row.workflowId,
      workflowExecutionId: row.id,
      version: row.version.version,
      requestId: row.requestId,
    });
    const sliceEnd = Date.now() + sliceMs;
    const deadline = row.deadlineAt.getTime();
    const previous = new Map(row.steps.map((step) => [step.stepId, step]));
    const loaded = loadData(row);
    const { data } = loaded;
    let { bytes } = loaded;

    const keyOf = (step) => ({
      organizationId: owner.organizationId,
      executionId: owner.executionId,
      stepId: step.id,
    });

    /** Ends this job and continues at `at` in another one. */
    async function continueLater(at, status, also) {
      await write(owner, { status }, async (tx) => {
        await also?.(tx);
        const next = await jobService.enqueue(tx, {
          type: 'workflow.run',
          organizationId: owner.organizationId,
          workflowExecutionId: owner.executionId,
          requestedById: row.startedById,
          requestId: row.requestId,
          scheduledFor: at,
        });
        const handover = { currentJobId: next.id, currentAttempt: 0 };
        await repository.update(tx, owner.organizationId, owner.executionId, handover);
      });
    }

    async function finish(status, failure, stepId) {
      const error = failure && { ...errorOf(failure), failedStepId: stepId };
      await write(owner, { ...error, status, finishedAt: new Date() });
      metrics.countWorkflowEnd(row, status);
      const durationMs = Date.now() - row.createdAt.getTime();
      const details = { status, durationMs, errorCode: failure?.code, stepId };
      log[failure ? 'warn' : 'info'](details, 'Workflow execution finished');
    }

    /** Checks and encrypts an output, and makes it available to later steps. */
    function accept(step, output) {
      if (!isWithinDepth(output, LIMITS.dataDepth)) {
        throw new JobFailure('DATA_TOO_LARGE', `The output has more than ${LIMITS.dataDepth} levels`);
      }
      const size = jsonBytes(output);
      if (size > LIMITS.outputBytes || bytes + size > LIMITS.totalBytes) {
        throw new JobFailure('DATA_TOO_LARGE', 'The output of this step is too large');
      }
      bytes += size;
      const { ciphertext, keyVersion } = secretBox.encrypt(output, workflowOutputContext(keyOf(step)));
      return { outputCiphertext: ciphertext, keyVersion };
    }

    async function succeed(step, position, output, extra) {
      const stored = output === undefined ? {} : accept(step, output);
      const now = new Date();
      const result = {
        ...stored,
        ...extra,
        status: 'SUCCEEDED',
        errorCode: null,
        errorMessage: null,
        resumeAt: null,
        finishedAt: now,
      };
      await saveResult(step, position, result);
      data.steps[step.id] = { status: 'SUCCEEDED', ...(output !== undefined && { output }) };
      log.info({ stepId: step.id, type: step.type }, 'Workflow step succeeded');
    }

    /** A request that was already sent is recorded even if the execution was cancelled meanwhile. */
    async function saveResult(step, position, result) {
      try {
        await write(owner, {}, (tx) =>
          repository.saveStep(tx, keyOf(step), { type: step.type, position, ...result }),
        );
      } catch (err) {
        if (!(err instanceof OwnershipLost)) throw err;
        await inOrganization(owner, async (tx) => {
          const current = await repository.findWithSteps(tx, owner.organizationId, owner.executionId);
          const wasMine = current.currentJobId === owner.jobId && current.currentAttempt === owner.attempt;
          if (wasMine) await repository.settleStep(tx, keyOf(step), result);
        });
        throw err;
      }
    }

    async function runHttp(step, position) {
      const { integrationId, timeoutSeconds, request } = step;
      // Before the step counts as started: a mistake here sends nothing.
      const input = buildRequest(request, data);
      let started;
      await write(owner, {}, async (tx) => {
        started = await repository.saveStep(tx, keyOf(step), {
          type: step.type,
          position,
          status: 'RUNNING',
          attempts: true,
          startedAt: new Date(),
          resumeAt: null,
        });
      });
      previous.set(step.id, started);
      const remaining = Math.max(1000, deadline - Date.now());
      const { executionId, response } = await executionService.runStep({
        organizationId: owner.organizationId,
        integrationId,
        userId: row.startedById,
        requestId: row.requestId,
        key: `workflow:${started.id}`,
        attempt: started.attempts,
        input,
        timeoutMs: Math.min(timeoutSeconds * 1000, remaining),
      });
      try {
        await succeed(step, position, response.data ?? null, { integrationExecutionId: executionId });
      } catch (err) {
        if (err instanceof JobFailure) err.executionId = executionId;
        throw err;
      }
    }

    /** Runs a step. Returns when the execution has to wait for it, otherwise null. */
    async function runStep(step, position) {
      if (step.type === 'transform') {
        await succeed(step, position, createResolver(data)(step.output), { startedAt: new Date() });
      } else if (step.type === 'condition') {
        const result = evaluateConditions(step, createResolver(data));
        await succeed(step, position, { result }, { startedAt: new Date() });
      } else if (step.type === 'delay') {
        const resumeAt = previous.get(step.id)?.resumeAt ?? new Date(Date.now() + step.seconds * 1000);
        if (resumeAt.getTime() > Date.now()) return { resumeAt, startedAt: new Date() };
        await succeed(step, position);
      } else {
        await runHttp(step, position);
      }
      return null;
    }

    const wait = (step, position, { resumeAt, ...details }) =>
      continueLater(resumeAt, 'WAITING', (tx) =>
        repository.saveStep(tx, keyOf(step), {
          type: step.type,
          position,
          status: 'WAITING',
          resumeAt,
          ...details,
        }),
      );

    const timeout = new JobFailure('EXECUTION_TIMEOUT', 'The execution reached its maximum duration');

    for (const [position, { step, guards }] of planSteps(row.version.definition.steps).entries()) {
      if (FINAL.has(previous.get(step.id)?.status)) continue;

      const isChosen = guards.every(
        ({ stepId, chosen }) => data.steps[stepId]?.output?.result === chosen,
      );
      if (!isChosen) {
        await saveResult(step, position, { status: 'SKIPPED', finishedAt: new Date() });
        data.steps[step.id] = { status: 'SKIPPED' };
        metrics.steps.inc({ type: step.type, status: 'SKIPPED' });
        continue;
      }
      if (Date.now() >= deadline) {
        const result = { ...errorOf(timeout), status: 'FAILED', resumeAt: null, finishedAt: new Date() };
        await saveResult(step, position, result);
        metrics.countStepFailure(step.type, timeout.code);
        return finish('FAILED', timeout, step.id);
      }
      if (Date.now() >= sliceEnd) return continueLater(new Date(), 'RUNNING');

      const startedAt = performance.now();
      const observeDuration = () => {
        if (step.type === 'delay') return;
        metrics.stepDuration.observe({ type: step.type }, (performance.now() - startedAt) / 1000);
      };
      try {
        const waiting = await runStep(step, position);
        if (!waiting) {
          observeDuration();
          metrics.steps.inc({ type: step.type, status: 'SUCCEEDED' });
          continue;
        }
        if (waiting.resumeAt.getTime() >= deadline) throw timeout;
        return await wait(step, position, waiting);
      } catch (err) {
        if (err instanceof OwnershipLost) throw err;
        const failure = toStepFailure(err);
        observeDuration();
        const error = errorOf(failure);
        const attempts = previous.get(step.id)?.attempts ?? 0;
        log.warn({ stepId: step.id, type: step.type, attempts, errorCode: failure.code }, 'Workflow step failed');

        if (failure.retryable && attempts < step.retry.maxAttempts) {
          const delayMs = step.retry.delaySeconds * 1000 * 2 ** (attempts - 1);
          const resumeAt = new Date(Date.now() + delayMs);
          if (resumeAt.getTime() < deadline) {
            const integrationExecutionId = failure.executionId;
            await wait(step, position, { resumeAt, ...error, integrationExecutionId });
            metrics.stepRetries.inc({ type: step.type });
            return;
          }
        }
        await saveResult(step, position, {
          ...error,
          ...(failure.executionId && { integrationExecutionId: failure.executionId }),
          status: 'FAILED',
          resumeAt: null,
          finishedAt: new Date(),
        });
        metrics.countStepFailure(step.type, failure.code);
        data.steps[step.id] = { status: 'FAILED' };
        if (failure === timeout || step.onError === 'stop') return finish('FAILED', failure, step.id);
      }
    }
    return finish('SUCCEEDED');
  }

  return {
    /** Advances an execution until it ends, has to wait, or used up its time slice. */
    async run({ job }) {
      try {
        await runJob({ job });
      } catch (err) {
        if (!(err instanceof OwnershipLost)) throw err;
        logger.info(
          { organizationId: job.organizationId, workflowExecutionId: job.workflowExecutionId },
          'Workflow execution was cancelled or continued elsewhere',
        );
      }
    },

    /**
     * Joins the transaction that records the final failure of the job. Returns a
     * function to call after the commit, if this ended the execution.
     */
    async fail(tx, { organizationId, workflowExecutionId: executionId, id: jobId }) {
      const message = 'RelayOps could not continue this execution';
      const error = errorOf({ code: 'INTERNAL_ERROR', message });
      const failed = await repository.failOf(tx, { organizationId, executionId, jobId }, error);
      if (!failed) return null;
      const steps = await repository.failRunningSteps(tx, organizationId, executionId, error);
      return () => {
        metrics.countWorkflowEnd(failed, 'FAILED');
        for (const { type } of steps) metrics.countStepFailure(type, error.errorCode);
      };
    },
  };
}
