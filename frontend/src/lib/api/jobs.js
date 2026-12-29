import { dataOf, get } from '../api-client';

/** Shows whether a worker is running. Without one, executions stay queued. */
export const getQueueHealth = (organizationId, options) =>
  get('/queues/health', { ...options, query: { organizationId } }).then(dataOf);
