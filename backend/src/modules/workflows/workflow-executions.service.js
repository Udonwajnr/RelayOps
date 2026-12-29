import { withOrganization } from '../../database/access-context.js';
import { isUniqueViolation } from '../../database/client.js';
import { AppError } from '../../utils/app-error.js';
import { fingerprint } from '../../utils/fingerprint.js';
import { isWithinDepth, jsonBytes } from '../../utils/json-limits.js';
import { toPage } from '../../utils/pagination.js';
import { workflowInputContext, workflowOutputContext } from '../../utils/secret-box.js';
import { can } from '../organizations/permissions.js';
import { LIMITS } from './limits.js';
import { redact } from './redact.js';
import { workflowExecutionsRepository as repository } from './workflow-executions.repository.js';
import { workflowsRepository } from './workflows.repository.js';

const workflowNotFound = () => new AppError(404, 'NOT_FOUND', 'Workflow not found');
const executionNotFound = () => new AppError(404, 'NOT_FOUND', 'Workflow execution not found');
const toError = ({ errorCode: code, errorMessage: message }) => (code ? { code, message } : null);

const toExecution = (row) => ({
  id: row.id,
  workflowId: row.workflowId,
  version: row.version.version,
  trigger: row.trigger,
  status: row.status,
  error: row.errorCode ? { ...toError(row), stepId: row.failedStepId } : null,
  startedById: row.startedById,
  requestId: row.requestId,
  createdAt: row.createdAt,
  startedAt: row.startedAt,
  finishedAt: row.finishedAt,
  deadlineAt: row.deadlineAt,
});

const toStep = (row) => ({
  id: row.stepId,
  type: row.type,
  status: row.status,
  attempts: row.attempts,
  error: toError(row),
  integrationExecutionId: row.integrationExecutionId,
  resumeAt: row.resumeAt,
  startedAt: row.startedAt,
  finishedAt: row.finishedAt,
});

/** Starts, shows and cancels executions. Running them is the engine's job. */
export function createWorkflowExecutionService({ prisma, secretBox, jobService, logger, metrics }) {
  /**
   * Records an execution of the version that is published now, and its first
   * job, in the caller's transaction.
   */
  async function start(tx, { organizationId, workflow, trigger, input, ...details }) {
    const { id: workflowId, publishedVersion } = workflow;
    const version = await workflowsRepository.findVersion(
      tx,
      organizationId,
      workflowId,
      publishedVersion,
    );
    const { maxDurationSeconds } = version.definition.settings;
    const { id } = await repository.create(tx, {
      ...details,
      organizationId,
      workflowId,
      versionId: version.id,
      trigger,
      deadlineAt: new Date(Date.now() + maxDurationSeconds * 1000),
    });
    const encrypted = secretBox.encrypt(input, workflowInputContext({ organizationId, id }));
    const job = await jobService.enqueue(tx, {
      type: 'workflow.run',
      organizationId,
      workflowExecutionId: id,
      requestedById: details.startedById,
      requestId: details.requestId,
    });
    return repository.update(tx, organizationId, id, {
      inputCiphertext: encrypted.ciphertext,
      keyVersion: encrypted.keyVersion,
      currentJobId: job.id,
    });
  }

  /** Without the lock, a workflow could be deleted between this and the insert, and run anyway. */
  async function findToStart(tx, organizationId, workflowId) {
    await workflowsRepository.lockForStart(tx, organizationId, workflowId);
    return workflowsRepository.find(tx, organizationId, workflowId);
  }

  function assertInputFits(input) {
    if (isWithinDepth(input, LIMITS.dataDepth) && jsonBytes(input) <= LIMITS.inputBytes) return;
    const message = `Input can have ${LIMITS.inputBytes} bytes and ${LIMITS.dataDepth} levels`;
    throw new AppError(413, 'INPUT_TOO_LARGE', message);
  }

  /** For triggers that can fire twice: the second time does nothing. */
  async function startOnce(request) {
    const { organizationId, workflowId, idempotencyKey } = request;
    try {
      const execution = await withOrganization(prisma, organizationId, async (tx) => {
        const workflow = await findToStart(tx, organizationId, workflowId);
        // Deactivated since the trigger fired.
        if (workflow?.status !== 'ACTIVE') return null;
        const { workflowId: _, ...rest } = request;
        return start(tx, { ...rest, workflow });
      });
      if (execution) reportStarted(organizationId, execution);
      return execution !== null;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      logger.info({ organizationId, workflowId, idempotencyKey }, 'Trigger was already handled');
      return true;
    }
  }

  /** Call it after the commit, so that a start that was rolled back is not counted. */
  function reportStarted(organizationId, { id, workflowId, trigger, version, requestId }) {
    metrics.workflowsCreated.inc({ trigger });
    logger.info(
      { organizationId, workflowId, workflowExecutionId: id, version: version.version, trigger, requestId },
      'Workflow execution created',
    );
  }

  async function cancelWhere(tx, organizationId, where) {
    const cancelled = await repository.cancel(tx, organizationId, where);
    const ids = cancelled.map(({ id }) => id);
    await jobService.cancelForWorkflowExecutions(tx, organizationId, ids);
    return cancelled;
  }

  const countCancelled = (cancelled) => {
    for (const execution of cancelled) metrics.countWorkflowEnd(execution, 'CANCELLED');
  };

  return {
    /** Starts a workflow by hand, whatever its trigger is. `input` becomes trigger.body. */
    async execute({ organizationId, workflowId, userId, requestId, input, idempotencyKey }) {
      assertInputFits(input);
      const key = idempotencyKey && `manual:${idempotencyKey}`;
      const requestFingerprint = fingerprint({ workflowId, input });
      const findPrevious = async () => {
        if (!key) return null;
        const previous = await withOrganization(prisma, organizationId, (tx) =>
          repository.findByKey(tx, organizationId, key),
        );
        if (previous && previous.requestFingerprint !== requestFingerprint) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This key was used for another request');
        }
        return previous && { replayed: true, execution: toExecution(previous) };
      };

      const previous = await findPrevious();
      if (previous) return previous;
      try {
        const execution = await withOrganization(prisma, organizationId, async (tx) => {
          const workflow = await findToStart(tx, organizationId, workflowId);
          if (!workflow) throw workflowNotFound();
          if (workflow.status !== 'ACTIVE') {
            throw new AppError(409, 'WORKFLOW_INACTIVE', 'Activate the workflow first');
          }
          return start(tx, {
            organizationId,
            workflow,
            trigger: 'MANUAL',
            input: { type: 'manual', body: input },
            startedById: userId,
            requestId,
            idempotencyKey: key,
            requestFingerprint,
          });
        });
        reportStarted(organizationId, execution);
        return { replayed: false, execution: toExecution(execution) };
      } catch (err) {
        const winner = isUniqueViolation(err) && (await findPrevious());
        if (winner) return winner;
        throw err;
      }
    },

    /** A webhook event handler. Starts every active workflow that listens to the webhook. */
    async startFromEvent({ organizationId, webhookId, event }) {
      const workflows = await withOrganization(prisma, organizationId, (tx) =>
        workflowsRepository.listForWebhook(tx, organizationId, webhookId),
      );
      if (workflows.length === 0) return false;
      const { id, payload: body, receivedAt } = event;
      assertInputFits(body);
      let isUsed = false;
      for (const { id: workflowId } of workflows) {
        const started = await startOnce({
          organizationId,
          workflowId,
          trigger: 'WEBHOOK',
          input: { type: 'webhook', body, event: { id, receivedAt: receivedAt.toISOString() } },
          idempotencyKey: `event:${id}:${workflowId}`,
        });
        isUsed ||= started;
      }
      return isUsed;
    },

    async startFromSchedule({ organizationId, workflowId, scheduleId, tickAt }) {
      // A tick can still be waiting in Redis after its schedule was removed.
      const isCurrent = await withOrganization(prisma, organizationId, (tx) =>
        workflowsRepository.scheduleExists(tx, organizationId, scheduleId),
      );
      if (!isCurrent) return;
      await startOnce({
        organizationId,
        workflowId,
        trigger: 'SCHEDULE',
        input: { type: 'schedule', scheduledFor: new Date(tickAt).toISOString() },
        idempotencyKey: `schedule:${scheduleId}:${tickAt}`,
      });
    },

    async list(organizationId, workflowId, query) {
      const rows = await withOrganization(prisma, organizationId, async (tx) => {
        if (!(await workflowsRepository.find(tx, organizationId, workflowId))) throw workflowNotFound();
        return repository.list(tx, organizationId, workflowId, query);
      });
      const { items, nextCursor } = toPage(rows, query.limit);
      return { items: items.map(toExecution), nextCursor };
    },

    /**
     * Everyone who may see workflows sees statuses and errors. The processed data
     * can hold customer data, so it is added only for roles that may execute.
     */
    async get(organizationId, executionId, role) {
      const row = await withOrganization(prisma, organizationId, (tx) =>
        repository.findWithSteps(tx, organizationId, executionId),
      );
      if (!row) throw executionNotFound();
      const execution = { ...toExecution(row), steps: row.steps.map(toStep) };
      if (!can(role, 'workflow:execute')) return execution;

      const reveal = (ciphertext, keyVersion, context) =>
        ciphertext === null ? null : redact(secretBox.decrypt({ ciphertext, keyVersion }, context));
      return {
        ...execution,
        input: reveal(row.inputCiphertext, row.keyVersion, workflowInputContext(row)),
        steps: row.steps.map((step) => ({
          ...toStep(step),
          output: reveal(step.outputCiphertext, step.keyVersion, workflowOutputContext(step)),
        })),
      };
    },

    /** No further step starts. A request that is being sent now cannot be recalled. */
    async cancel(organizationId, executionId) {
      let cancelled;
      const row = await withOrganization(prisma, organizationId, async (tx) => {
        cancelled = await cancelWhere(tx, organizationId, { id: executionId });
        const found = await repository.findWithSteps(tx, organizationId, executionId);
        if (!found) throw executionNotFound();
        if (cancelled.length === 0) {
          const message = `An execution that is ${found.status.toLowerCase()} cannot be cancelled`;
          throw new AppError(409, 'EXECUTION_NOT_CANCELLABLE', message);
        }
        return found;
      });
      countCancelled(cancelled);
      logger.info({ organizationId, workflowExecutionId: executionId }, 'Workflow execution cancelled');
      return { ...toExecution(row), steps: row.steps.map(toStep) };
    },

    /** Joins the transaction that deletes the workflow. Returns a function to call after its commit. */
    async cancelAllOf(tx, organizationId, workflowId) {
      const cancelled = await cancelWhere(tx, organizationId, { workflowId });
      return () => countCancelled(cancelled);
    },
  };
}
