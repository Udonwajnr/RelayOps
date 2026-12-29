import { withOrganization } from '../../database/access-context.js';
import { AppError } from '../../utils/app-error.js';
import { jobInputContext } from '../../utils/secret-box.js';
import { JobFailure } from './job-failure.js';
import { jobsRepository as repository } from './jobs.repository.js';

const ERASED = { inputCiphertext: null, keyVersion: null };

function toFailure(err) {
  if (err instanceof JobFailure) return err;
  // Refused by a service, for example because the integration is now disabled.
  if (err instanceof AppError && err.statusCode < 500) {
    return new JobFailure(err.code, err.message, { cause: err });
  }
  return new JobFailure('INTERNAL_ERROR', 'An unexpected error occurred', {
    retryable: true,
    cause: err,
  });
}

/**
 * Runs one attempt of a job and records its outcome. It knows nothing about
 * BullMQ, which only decides when the next attempt happens.
 *
 * `handlers` maps a job type to `{ run, onFailed }`. `run` gets
 * `{ job, input }` and may return `{ executionId }`. `onFailed(tx, job)` is
 * called once, in the transaction of the final failure, and may return a
 * function to run after the commit.
 */
export function createJobRunner({ prisma, secretBox, handlers, logger }) {
  async function settle(job, data, also) {
    let afterCommit;
    const settled = await withOrganization(prisma, job.organizationId, async (tx) => {
      const isMine = await repository.settle(tx, job, data);
      if (isMine) afterCommit = await also?.(tx, job);
      return isMine;
    });
    afterCommit?.();
    return settled;
  }

  async function recordFailure(job, failure, log) {
    const { code, message, executionId } = failure;
    const willRetry = failure.retryable && job.attempts < job.maxAttempts;
    const error = { errorCode: code, errorMessage: message, ...(executionId && { executionId }) };
    const data = willRetry
      ? { ...error, status: 'QUEUED' }
      : { ...error, ...ERASED, status: 'FAILED', finishedAt: new Date() };
    if (!(await settle(job, data, willRetry ? null : handlers[job.type]?.onFailed))) {
      log.warn('Job was taken over by another worker');
      return { status: 'SKIPPED' };
    }
    // Only unexpected errors carry a cause worth a stack trace.
    const details = { errorCode: code, ...(code === 'INTERNAL_ERROR' && { err: failure.cause }) };
    if (willRetry) log.warn(details, 'Job will be retried');
    else log.error(details, 'Job failed permanently');
    return { status: willRetry ? 'RETRY' : 'FAILED', errorCode: code };
  }

  return {
    /** Returns the status COMPLETED, RETRY, FAILED or SKIPPED. Rejects if nothing could be recorded. */
    async run({ organizationId, jobId }) {
      const job = await withOrganization(prisma, organizationId, (tx) =>
        repository.claim(tx, organizationId, jobId),
      );
      if (!job) {
        logger.info({ organizationId, jobId }, 'Job skipped: cancelled or already finished');
        return { status: 'SKIPPED' };
      }
      const log = logger.child({
        organizationId,
        jobId,
        queue: job.queue,
        type: job.type,
        requestId: job.requestId,
        attempt: job.attempts,
        maxAttempts: job.maxAttempts,
      });
      // Every allowed attempt has started, and the last one never reported back.
      if (job.attempts > job.maxAttempts) {
        const message = 'The worker stopped repeatedly while running this job';
        return recordFailure(job, new JobFailure('WORKER_LOST', message), log);
      }

      log.info('Job started');
      const startedAt = Date.now();
      let result;
      try {
        const handler = handlers[job.type];
        if (!handler) throw new JobFailure('UNKNOWN_JOB_TYPE', 'This job type is not supported');
        const input =
          job.inputCiphertext === null
            ? undefined
            : secretBox.decrypt(
                { ciphertext: job.inputCiphertext, keyVersion: job.keyVersion },
                jobInputContext(job),
              );
        result = await handler.run({ job, input });
      } catch (err) {
        return recordFailure(job, toFailure(err), log);
      }

      const recorded = await settle(job, {
        ...ERASED,
        status: 'COMPLETED',
        finishedAt: new Date(),
        errorCode: null,
        errorMessage: null,
        ...(result?.executionId && { executionId: result.executionId }),
      });
      if (!recorded) {
        log.warn('Job was taken over by another worker');
        return { status: 'SKIPPED' };
      }
      log.info({ durationMs: Date.now() - startedAt }, 'Job completed');
      return { status: 'COMPLETED' };
    },
  };
}
