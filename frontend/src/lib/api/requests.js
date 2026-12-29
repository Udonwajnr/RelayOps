import { get } from '../api-client';

/** Single requests made through integrations. Workflow executions are in executions.js. */
export const listRequests = (organizationId, query, options) =>
  get(`/organizations/${organizationId}/executions`, { ...options, query });
