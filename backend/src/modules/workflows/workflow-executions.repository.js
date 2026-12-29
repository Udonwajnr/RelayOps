import { idsIn, pageArgs } from '../../utils/pagination.js';

const UNFINISHED = { in: ['QUEUED', 'RUNNING', 'WAITING'] };
const SUMMARY = {
  id: true,
  workflowId: true,
  trigger: true,
  status: true,
  errorCode: true,
  errorMessage: true,
  failedStepId: true,
  startedById: true,
  requestId: true,
  deadlineAt: true,
  startedAt: true,
  finishedAt: true,
  createdAt: true,
  requestFingerprint: true,
  version: { select: { version: true } },
};

export const workflowExecutionsRepository = {
  create: (db, data) => db.workflowExecution.create({ data, select: { id: true } }),
  update: (db, organizationId, id, data) =>
    db.workflowExecution.update({ where: { id, organizationId }, data, select: SUMMARY }),
  findByKey: (db, organizationId, idempotencyKey) =>
    db.workflowExecution.findUnique({
      where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
      select: SUMMARY,
    }),
  list: async (db, organizationId, workflowId, { status, ...page }) => {
    const { beforeId, take } = pageArgs(page);
    const id = status
      ? idsIn(await db.$queryRaw`
          SELECT id FROM workflow_execution_ids(${organizationId}::uuid, ${workflowId}::uuid,
            ${status}::"WorkflowExecutionStatus", ${page.cursor ?? null}::uuid, ${take}::integer) AS id`)
      : beforeId;
    return db.workflowExecution.findMany({
      where: { organizationId, workflowId, id },
      select: SUMMARY,
      orderBy: { id: 'desc' },
      take,
    });
  },
  /** Includes the encrypted data. */
  findWithSteps: (db, organizationId, id) =>
    db.workflowExecution.findUnique({
      where: { id, organizationId },
      include: { version: true, steps: { orderBy: { position: 'asc' } } },
    }),

  /** Returns those that were still unfinished. `where` selects by `id` or `workflowId`. */
  cancel: async (db, organizationId, where) => {
    const rows = await db.workflowExecution.updateManyAndReturn({
      where: { ...where, organizationId, status: UNFINISHED },
      data: { status: 'CANCELLED', finishedAt: new Date() },
      select: { id: true, trigger: true, createdAt: true },
    });
    const ids = rows.map(({ id }) => id);
    // A step that is running now is settled by its worker.
    await db.workflowStepExecution.updateMany({
      where: { organizationId, executionId: { in: ids }, status: 'WAITING' },
      data: { status: 'CANCELLED', finishedAt: new Date(), resumeAt: null },
    });
    return rows;
  },

  // For the engine. `owner` is { organizationId, executionId, jobId, attempt }.

  /** Makes this attempt of this job the only one that may write. */
  takeOwnership: async (db, { organizationId, executionId, jobId, attempt }) => {
    const { count } = await db.workflowExecution.updateMany({
      where: {
        id: executionId,
        organizationId,
        currentJobId: jobId,
        currentAttempt: { lt: attempt },
        status: UNFINISHED,
      },
      data: { currentAttempt: attempt, status: 'RUNNING' },
    });
    return count === 1;
  },
  setStarted: (db, organizationId, id) =>
    db.workflowExecution.updateMany({
      where: { id, organizationId, startedAt: null },
      data: { startedAt: new Date() },
    }),
  /**
   * Changes the execution if this worker still owns it and it was not
   * cancelled. The row stays locked until the transaction ends, so a
   * cancellation cannot slip in between this and the writes that follow.
   */
  updateOwned: async (db, { organizationId, executionId, jobId, attempt }, data) => {
    const { count } = await db.workflowExecution.updateMany({
      where: {
        id: executionId,
        organizationId,
        currentJobId: jobId,
        currentAttempt: attempt,
        status: 'RUNNING',
      },
      // Never empty, because only a real update locks the row.
      data: { currentAttempt: attempt, ...data },
    });
    return count === 1;
  },
  /** Fails what this job left unfinished, and returns it, or null. */
  failOf: async (db, { organizationId, executionId, jobId }, error) => {
    const [failed] = await db.workflowExecution.updateManyAndReturn({
      where: { id: executionId, organizationId, currentJobId: jobId, status: UNFINISHED },
      data: { ...error, status: 'FAILED', finishedAt: new Date() },
      select: { trigger: true, createdAt: true },
    });
    return failed ?? null;
  },
  failRunningSteps: (db, organizationId, executionId, error) =>
    db.workflowStepExecution.updateManyAndReturn({
      where: { organizationId, executionId, status: 'RUNNING' },
      data: { ...error, status: 'FAILED', finishedAt: new Date() },
      select: { type: true },
    }),

  saveStep: (db, { organizationId, executionId, stepId }, { attempts, ...data }) =>
    db.workflowStepExecution.upsert({
      where: { organizationId, executionId_stepId: { executionId, stepId } },
      create: { organizationId, executionId, stepId, attempts: attempts ? 1 : 0, ...data },
      update: { ...data, ...(attempts && { attempts: { increment: 1 } }) },
    }),
  /** Only a running step gets a result, even after its execution was cancelled. */
  settleStep: (db, { organizationId, executionId, stepId }, data) =>
    db.workflowStepExecution.updateMany({
      where: { organizationId, executionId, stepId, status: 'RUNNING' },
      data,
    }),
};
