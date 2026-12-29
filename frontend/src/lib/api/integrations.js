import { dataOf, del, get, getAll, patch, post, put } from '../api-client';

const at = (organizationId, integrationId, rest = '') =>
  `/organizations/${organizationId}/integrations/${integrationId}${rest}`;

export const listConnectors = (options) => get('/connectors', options).then(dataOf);
export const listIntegrations = (organizationId, options) =>
  getAll(`/organizations/${organizationId}/integrations`, options);
export const getIntegration = (organizationId, id, options) =>
  get(at(organizationId, id), options).then(dataOf);
export const createIntegration = (organizationId, body) =>
  post(`/organizations/${organizationId}/integrations`, body).then(dataOf);
export const updateIntegration = (organizationId, id, body) =>
  patch(at(organizationId, id), body).then(dataOf);
export const deleteIntegration = (organizationId, id) => del(at(organizationId, id));
export const setCredentials = (organizationId, id, body) =>
  put(at(organizationId, id, '/credentials'), body).then(dataOf);
export const revokeCredentials = (organizationId, id) => del(at(organizationId, id, '/credentials'));
/** The external service has up to 60 seconds, including retries. */
export const testIntegration = (organizationId, id) =>
  post(at(organizationId, id, '/test'), undefined, { timeoutMs: 70_000 }).then(dataOf);
