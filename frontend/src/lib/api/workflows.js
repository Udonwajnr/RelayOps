import { dataOf, del, get, getAll, patch, post } from '../api-client';

const query = (organizationId) => ({ query: { organizationId } });

export const listWorkflows = (organizationId, { signal } = {}) =>
  getAll('/workflows', { query: { organizationId }, signal });
export const getWorkflow = (organizationId, id, { signal } = {}) =>
  get(`/workflows/${id}`, { ...query(organizationId), signal }).then(dataOf);
export const createWorkflow = (organizationId, body) =>
  post('/workflows', body, query(organizationId)).then(dataOf);
export const updateWorkflow = (organizationId, id, body) =>
  patch(`/workflows/${id}`, body, query(organizationId)).then(dataOf);
export const deleteWorkflow = (organizationId, id) => del(`/workflows/${id}`, query(organizationId));
export const duplicateWorkflow = (organizationId, id) =>
  post(`/workflows/${id}/duplicate`, {}, query(organizationId)).then(dataOf);
export const publishWorkflow = (organizationId, id, revision) =>
  post(`/workflows/${id}/publish`, { revision }, query(organizationId)).then(dataOf);
export const setWorkflowActive = (organizationId, id, isActive) =>
  post(`/workflows/${id}/${isActive ? 'activate' : 'deactivate'}`, undefined, query(organizationId)).then(dataOf);
