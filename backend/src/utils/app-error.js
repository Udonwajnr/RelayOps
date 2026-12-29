/**
 * An expected failure that is safe to describe to the client.
 * Anything that is not an AppError is reported as a generic 500.
 */
export class AppError extends Error {
  constructor(statusCode, code, message, { details, cause } = {}) {
    super(message, { cause });
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}
