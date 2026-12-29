import { dataOf, get, post } from '../api-client';

export const listExecutions = (organizationId, workflowId, query, options) =>
  get(`/workflows/${workflowId}/executions`, { ...options, query: { ...query, organizationId } });
export const getExecution = (organizationId, id, options) =>
  get(`/workflow-executions/${id}`, { ...options, query: { organizationId } }).then(dataOf);
/** With the same key, a repeated click or request starts one execution only. */
export const startExecution = (organizationId, workflowId, { input, idempotencyKey }) =>
  post(`/workflows/${workflowId}/execute`, { input }, {
    query: { organizationId },
    headers: { 'idempotency-key': idempotencyKey },
  }).then(dataOf);
export const cancelExecution = (organizationId, id) =>
  post(`/workflow-executions/${id}/cancel`, undefined, { query: { organizationId } }).then(dataOf);
