import { AppError } from '../../utils/app-error.js';

/** One message for every cause, so callers cannot learn why a credential failed. */
export function unauthenticated() {
  return new AppError(401, 'UNAUTHENTICATED', 'Authentication is required');
}
