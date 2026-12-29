/**
 * An expected failure of a job. The code and message are stored and shown to
 * the organization, so they must not contain secrets or remote content.
 */
export class JobFailure extends Error {
  constructor(code, message, { retryable = false, executionId, cause } = {}) {
    super(message, { cause });
    this.name = 'JobFailure';
    this.code = code;
    this.retryable = retryable;
    this.executionId = executionId;
  }
}
